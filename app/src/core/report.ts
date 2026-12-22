// Turns what an employee pasted into a "Report a suspicious email" request into plain
// descriptors: sender, reply-to, authentication results, links (with their visible text),
// attachment names and body text. Pure string work: nothing is fetched, so a reported
// link is never opened.

/** The raw request, as read from the JSM issue. Every field is optional except text. */
export interface ReportInput {
  /** The request summary (often the email subject, or "Phishing?"). */
  summary?: string;
  /** The pasted email: headers and/or body, plain text, Markdown or HTML. */
  text: string;
  /** Optional structured fields from the request form, when the reporter filled them. */
  sender?: string;
  subject?: string;
}

export interface Mailbox {
  /** Lower-cased address, e.g. "security@paypa1-alerts.com". */
  address: string;
  displayName: string;
  /** Lower-cased domain part of the address. */
  domain: string;
}

export type AuthResult = "pass" | "fail" | "softfail" | "none" | "unknown";

export interface AuthResults {
  spf: AuthResult;
  dkim: AuthResult;
  dmarc: AuthResult;
}

export interface LinkDescriptor {
  href: string;
  /** Visible link text when the paste had it (Markdown, HTML or "text <url>"), else "". */
  text: string;
}

export interface ParsedReport {
  subject: string;
  /** The subject came from the email itself, not from what the reporter typed as a summary. */
  subjectFromEmail: boolean;
  from: Mailbox | null;
  replyTo: Mailbox | null;
  returnPath: Mailbox | null;
  auth: AuthResults;
  links: LinkDescriptor[];
  attachments: string[];
  /** Body text with headers, HTML tags and link markup removed, whitespace collapsed. */
  body: string;
}

const MAX_LINKS = 25;
/** Jira caps descriptions near 32k characters; anything past this is ignored. */
export const MAX_INPUT_CHARS = 64_000;

// "Name" <addr>, Name <addr>, <addr>, or a bare addr.
const MAILBOX_RE = /^\s*(?:"?([^"<]*?)"?\s*)?<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$|^\s*([^\s<>"]+@[^\s<>"]+)\s*$/;

export function parseMailbox(raw: string | undefined): Mailbox | null {
  if (!raw) return null;
  // "<<a@b>>": brackets the paste kept plus the ones added back for a mailto link.
  // Runs of spaces are collapsed and very long values cut (keeping the end, where the address
  // is): the pattern below backtracks badly, and one crafted line could stall the whole queue.
  const flat = raw.replace(/\s+/g, " ").trim();
  const clean = (flat.length > 1000 ? flat.slice(0, 300) + flat.slice(-700) : flat).replace(/<\s*<([^<>]*)>\s*>/g, "<$1>");
  // '"Name" a@b.example': some editors drop the angle brackets. The last address is the real one.
  const m = clean.match(MAILBOX_RE) ?? clean.replace(/\s([^\s<>"]+@[^\s<>"]+)$/, " <$1>").match(MAILBOX_RE);
  if (!m) return null;
  const address = (m[2] ?? m[3] ?? "").toLowerCase().replace(/^mailto:/, "");
  const at = address.lastIndexOf("@");
  if (at < 1 || at === address.length - 1) return null;
  return { address, displayName: (m[1] ?? "").trim(), domain: address.slice(at + 1) };
}

/**
 * Header lines at the start of the paste (or after a "Forwarded message" marker), e.g.
 * "From: ...". Folded continuation lines (starting with whitespace) are joined.
 */
function readHeaders(text: string): Map<string, string> {
  const headers = new Map<string, string>();
  let last: string | null = null;
  for (const line of text.split(/\r?\n/)) {
    const h = line.match(/^\s*([A-Za-z][A-Za-z-]{1,40}):\s?(.*)$/);
    if (h) {
      last = h[1].toLowerCase();
      if (!headers.has(last)) headers.set(last, h[2].trim());
      continue;
    }
    if (last && /^[ \t]+\S/.test(line)) {
      headers.set(last, `${headers.get(last)} ${line.trim()}`);
      continue;
    }
    last = null;
  }
  return headers;
}

function authValue(headers: Map<string, string>, mech: "spf" | "dkim" | "dmarc"): AuthResult {
  const sources = [headers.get("authentication-results") ?? "", headers.get("arc-authentication-results") ?? ""];
  if (mech === "spf") sources.push(headers.get("received-spf") ?? "");
  for (const s of sources) {
    const m = s.match(new RegExp(`\\b${mech}\\s*=\\s*(pass|fail|softfail|none|neutral|temperror|permerror)\\b`, "i"))
      ?? (mech === "spf" ? s.match(/^\s*(pass|fail|softfail|none|neutral)\b/i) : null);
    if (m) {
      const v = m[1].toLowerCase();
      if (v === "pass" || v === "fail" || v === "softfail" || v === "none") return v;
      if (v === "permerror") return "fail";
      return "unknown";
    }
  }
  return "unknown";
}

const URL_RE = /\bhttps?:\/\/[^\s<>"'()\]]+[^\s<>"'()\].,;:!?]/gi;
const MD_LINK_RE = /\[([^\]]{1,200})\]\((https?:\/\/[^\s)]+)\)/gi;
const HTML_LINK_RE = /<a\b[^<>]{0,2000}?\bhref\s*=\s*["']([^"'<>]{1,4000})["'][^<>]{0,2000}>([\s\S]{0,300}?)<\/a>/gi;
// Outlook/Gmail plain-text style: "Verify now <https://evil.example/x>".
const ANGLE_LINK_RE = /([^\n<>]{1,80}?)\s{0,10}<(https?:\/\/[^\s>]+)>/gi;

const stripTags = (s: string) => s.replace(/<[^<>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\s+/g, " ").trim();

// Jira turns bare hostnames in pasted text into links, including the ones in mail-server
// headers ("mx.example.com", "smtp.mailfrom=evil.example"). Those aren't links in the email.
// Only links whose text is the address itself are dropped, and only on these header lines (or
// when the host can't be real), so an attacker can't hide a labelled link behind "Received:".
const SERVER_HEADER_RE = /^\s*(authentication-results|arc-[a-z-]+|received(-spf)?|return-path|dkim-signature|message-id)\s*:/i;
const AUTOLINK_RE = /\[([^\]]{1,200})\]\(https?:\/\/([^\s)]+?)\/?\)/gi;

function dropHeaderAutolinks(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const header = SERVER_HEADER_RE.test(line);
      return line.replace(AUTOLINK_RE, (whole, label: string, target: string) =>
        label.trim().toLowerCase() === target.toLowerCase() && (header || /^[^/?#]*=/.test(target)) ? label : whole);
    })
    .join("\n");
}

/**
 * Mail security tools rewrite links to pass through their own site (Outlook Safe Links,
 * Proofpoint), and scammers hide behind Google's redirect. The real destination is written in
 * the address itself, so it can be read without opening anything. Unreadable: left as it is.
 */
export function unwrapLink(href: string): string {
  let current = href;
  for (let i = 0; i < 3; i++) {
    let next: string | null = null;
    try {
      const u = new URL(current);
      const host = u.hostname.toLowerCase();
      if (host.endsWith(".safelinks.protection.outlook.com")) next = u.searchParams.get("url");
      else if (host === "urldefense.com" || host === "urldefense.proofpoint.com") {
        const v2 = u.pathname.startsWith("/v2/") ? u.searchParams.get("u") : null;
        next = v2 ? decodeURIComponent(v2.replace(/-/g, "%").replace(/_/g, "/")) : (current.match(/\/v3\/__(https?:\/\/.+?)__;/i)?.[1] ?? null);
      } else if (/^(www\.)?google\.com$/.test(host) && u.pathname === "/url") next = u.searchParams.get("q") ?? u.searchParams.get("url");
      if (!next || !/^https?:\/\//i.test(next)) return current;
      new URL(next);
    } catch {
      return current;
    }
    current = next;
  }
  return current;
}

/**
 * Undoes what pasting, forwarding and careful reporters do to an email: "> " quoting, bold
 * header labels, invisible characters inside words, and defanged links (hxxps://evil[.]com).
 */
export function normalizePaste(text: string): string {
  return text
    .replace(/[ \t\u00A0]{20,}/g, " ")
    .replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/^[ \t]*(?:>[ \t]?)+/gm, "")
    .replace(/^[ \t]*\*{1,2}([A-Za-z][A-Za-z-]{1,40})(?::\*{1,2}|\*{1,2}:)/gm, "$1:")
    .replace(/\[:\]\/\//g, "://")
    .replace(/\bhxxp(s?):\/\//gi, "http$1://")
    .replace(/(?<=[a-z0-9])(?:\[\.\]|\(\.\)|\[dot\])(?=[a-z0-9])/gi, ".");
}

export function extractLinks(raw: string): LinkDescriptor[] {
  const text = dropHeaderAutolinks(raw);
  const out: LinkDescriptor[] = [];
  const seen = new Set<string>();
  const add = (href: string, label: string) => {
    const key = `${href}\u0000${label}`;
    if (seen.has(key) || out.length >= MAX_LINKS) return;
    seen.add(key);
    out.push({ href, text: label });
  };
  let rest = text;
  for (const m of text.matchAll(HTML_LINK_RE)) {
    if (/^https?:/i.test(m[1])) add(m[1], stripTags(m[2]));
    rest = rest.replace(m[0], " ");
  }
  for (const m of rest.matchAll(MD_LINK_RE)) {
    add(m[2], m[1].trim());
    rest = rest.replace(m[0], " ");
  }
  for (const m of rest.matchAll(ANGLE_LINK_RE)) {
    // Drop a leading "Label: " but never the "https:" of a URL shown as the text.
    const label = m[1].replace(/^.*>\s*/, "").replace(/^[^:]*:\s+(?=\S)/, "").trim();
    add(m[2], label);
    rest = rest.replace(m[0], " ");
  }
  const labelled = new Set(out.map((l) => l.href));
  for (const m of rest.matchAll(URL_RE)) {
    if (!labelled.has(m[0])) add(m[0], "");
  }
  return out.map((l) => ({ ...l, href: unwrapLink(l.href) }));
}

const ATTACHMENT_RE = /\b[\w ()\-.]{1,80}?\.(html?|shtml|svg|iso|img|vhd|exe|scr|js|vbs|hta|lnk|bat|cmd|msi|one|docm|xlsm|pptm|zip|rar|7z|pdf|docx?|xlsx?)\b/gi;

function extractAttachments(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .filter((l) => /\b(attach(ed|ment)s?|📎)\b|^\s*\[?attachment/i.test(l) || /content-disposition:\s*attachment/i.test(l));
  const names = new Set<string>();
  for (const line of lines) {
    for (const m of line.matchAll(ATTACHMENT_RE)) {
      // URLs are links, not attachments.
      if (/https?:\/\//i.test(line.slice(Math.max(0, (m.index ?? 0) - 10), (m.index ?? 0) + m[0].length))) continue;
      names.add(m[0].replace(/^.*?(?:attach(?:ed|ments?)?|📎)\s*:?\s*/i, "").trim());
    }
  }
  return [...names].filter(Boolean).slice(0, 10);
}

function bodyText(text: string): string {
  return stripTags(
    text
      .split(/\r?\n/)
      .filter((l) => !/^\s*[A-Za-z][A-Za-z-]{1,40}:\s/.test(l) || /^\s*(dear|hi|hello|note|important|warning|action required)\b/i.test(l))
      .join("\n")
      .replace(MD_LINK_RE, "$1")
      .replace(/<(https?:\/\/[^\s>]+)>/g, " "),
  );
}

// "From" and "Subject" in the header block other-language mail clients write when forwarding.
const FROM_ALIASES = ["von", "de", "da", "van", "fra"];
const SUBJECT_ALIASES = ["betreff", "asunto", "objet", "oggetto", "assunto", "onderwerp"];

export function parseReport(raw: ReportInput): ParsedReport {
  const input: ReportInput = {
    ...raw,
    text: normalizePaste((raw.text ?? "").slice(0, MAX_INPUT_CHARS)),
    subject: raw.subject?.slice(0, 1000),
    summary: raw.summary?.slice(0, 1000),
    sender: raw.sender?.slice(0, 500),
  };
  const headers = readHeaders(input.text);
  let from = parseMailbox(input.sender) ?? parseMailbox(headers.get("from"));
  let subject = input.subject ?? headers.get("subject");
  if (!from) {
    // Only when the value really is an address: "De:" also starts ordinary sentences.
    from = FROM_ALIASES.map((a) => parseMailbox(headers.get(a))).find((m) => m !== null) ?? null;
    if (from) subject ??= SUBJECT_ALIASES.map((a) => headers.get(a)).find((v) => v !== undefined);
  }
  return {
    subject: (subject ?? input.summary ?? "").trim(),
    subjectFromEmail: subject !== undefined,
    from,
    replyTo: parseMailbox(headers.get("reply-to")),
    returnPath: parseMailbox(headers.get("return-path")),
    auth: { spf: authValue(headers, "spf"), dkim: authValue(headers, "dkim"), dmarc: authValue(headers, "dmarc") },
    links: extractLinks(input.text),
    attachments: extractAttachments(input.text),
    body: bodyText(input.text),
  };
}
