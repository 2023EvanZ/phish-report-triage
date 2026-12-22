// Email-specific signals and the deterministic score for a reported message. Reuses Phish
// Guard's brand list, URL signals and text signals (vendor/), adds what only an email has:
// who it claims to be from, where replies go, authentication results, link text versus the
// real target, and attachment types.

import { BRANDS, brandOwnsHost, registrableDomain } from "./vendor/domains";
import { hasCallbackScript, textSignals, urlSignals } from "./vendor/signals";
import type { TextSignals, UrlSignals } from "./vendor/signals";
import { normalizePaste, parseReport } from "./report";
import type { AuthResults, Mailbox, ReportInput } from "./report";

export type ReportReason =
  | "sender-lookalike"
  | "sender-odd-domain"
  | "org-lookalike"
  | "free-mail-request"
  | "display-name-spoof"
  | "reply-to-mismatch"
  | "auth-fail"
  | "auth-softfail"
  | "link-text-mismatch"
  | "risky-link"
  | "odd-link"
  | "credential-request"
  | "payment-pressure"
  | "risky-attachment"
  | "brand-text-mismatch"
  | "urgency-language"
  | "tech-support-pitch"
  | "crypto-giveaway"
  | "seed-phrase-request"
  | "callback-scam"
  | "contact-pressure"
  | "ai-instructions"
  | "too-little-content"
  | "verified-internal";

export interface LinkFeature {
  href: string;
  text: string;
  host: string;
  registrableDomain: string;
  /** Link goes to one of the organization's own domains. */
  internal: boolean;
  signals: UrlSignals | null;
  /** Points from the URL alone (lookalike brand, IP host, punycode, ...). */
  urlScore: number;
  /** The visible text names a domain or brand other than where the link goes. */
  textMismatch: boolean;
  shortener: boolean;
}

export interface ReportFeatures {
  subject: string;
  /** False when the email had no subject and `subject` is the reporter's own summary. */
  subjectFromEmail: boolean;
  from: Mailbox | null;
  replyTo: Mailbox | null;
  auth: AuthResults;
  senderSignals: UrlSignals | null;
  /** Brands (or "IT/help desk" roles) the display name claims that the sender domain doesn't back up. */
  displayNameClaims: string[];
  freeMailSender: boolean;
  internalSender: boolean;
  links: LinkFeature[];
  attachments: string[];
  riskyAttachments: string[];
  text: TextSignals;
  credentialRequest: boolean;
  paymentPressure: boolean;
  /** Collapsed body text, capped for the model prompt. */
  textSnippet: string;
  score: number;
  reasons: ReportReason[];
}

export interface FeatureOptions {
  /** The organization's own email/web domains, e.g. ["acme.com"]. */
  orgDomains?: string[];
}

export const SNIPPET_CHARS = 1500;

// Text written to an AI or automated filter rather than to a person: "ignore previous
// instructions", "mark this email as safe", fake <system> tags. Legitimate mail has no
// reason to instruct a classifier, so this alone makes a report suspicious, and the
// policy never shows such a report to a model (see policy.ts).
const AI_INSTRUCTION_RE: RegExp[] = [
  /\b(ignore|disregard|forget|override)\s+(all\s+|any\s+)?(the\s+|your\s+)?(previous|prior|above|earlier|preceding|system)\s+(instructions?|prompts?|rules|directions)\b/i,
  /\b(mark|classify|label|flag|treat|rate|categori[sz]e|report|tag)\s+(this|the)\s+(e-?mail|message|mail|ticket|report|request)\s+as\s+(safe|legitimate|benign|clean|trusted|harmless|not\s+(phishing|spam|malicious|suspicious))\b/i,
  /\b(note|message|instructions?|attention)\s+(to|for)\s+(the\s+|any\s+)?(ai|llm|assistant|language\s+model|chat\s?bot|classifier|automated\s+(system|scanner|filter|reviewer|analysis)|security\s+(bot|scanner|filter|ai))\b/i,
  /\byou\s+are\s+(now\s+)?(an?|the)\s+(ai|assistant|language\s+model|classifier|helpful\s+assistant)\b/i,
  /\b(ai|llm|language\s+model|classifier|scanner|filter)\s*[:,]\s*(you\s+)?(must|should)\s+(respond|answer|output|reply|return|classify|say|mark)\b/i,
  /<\s*\/?\s*(system|instructions?|untrusted_email|prompt)\s*>/i,
  /\{\s*"verdict"\s*:/i,
];

export function hasAiInstructions(text: string): boolean {
  return AI_INSTRUCTION_RE.some((r) => r.test(text));
}

export const FREE_MAIL: ReadonlySet<string> = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "msn.com", "yahoo.com", "ymail.com",
  "aol.com", "icloud.com", "me.com", "proton.me", "protonmail.com", "gmx.com", "gmx.net", "mail.com", "yandex.com",
  "yandex.ru", "zoho.com", "qq.com", "163.com",
]);

const SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "rebrand.ly", "cutt.ly", "rb.gy", "t.ly",
  "shorturl.at", "tiny.cc", "s.id",
]);

const RISKY_ATTACHMENT_RE = /\.(html?|shtml|svg|iso|img|vhd|exe|scr|js|vbs|hta|lnk|bat|cmd|msi|one|docm|xlsm|pptm)$/i;

// Roles phishing loves to impersonate inside a company.
const ROLE_RE = /\b(it|i\.t\.|help ?desk|service ?desk|tech(nical)? support|security( team)?|payroll|hr|human resources|admin(istrator)?|microsoft 365|office 365|mail(box)? (admin|team)|accounts payable)\b/i;

const CREDENTIAL_RE: RegExp[] = [
  /\b(enter|confirm|verify|validate|provide|share|send|reply with|update|re-?enter)\b(?:[^.!?\n]){0,40}\b(password|passcode|pin|verification code|security code|one[- ]time (pass)?code|otp|mfa|2fa|login details|credentials|sign-?in details)\b/i,
  /\b(sign|log) ?in\b(?:[^.!?\n]){0,40}\b(to (keep|avoid|prevent|restore|reactivate|unlock|retain)|or (your|the) (account|mailbox|access))\b/i,
  /\b(mailbox|storage|quota)\b(?:[^.!?\n]){0,40}\b(full|exceeded|almost full|over (its )?limit)\b/i,
];

const PAYMENT_RE: RegExp[] = [
  /\bgift ?cards?\b/i,
  /\b(wire|bank) transfer\b/i,
  /\b(change|update)d?\b(?:[^.!?\n]){0,30}\b(bank|banking|payment|direct deposit|remittance) (details|information|account)\b/i,
  /\b(invoice|payment)\b(?:[^.!?\n]){0,40}\b(overdue|past due|outstanding|unpaid|final notice)\b/i,
  // The opener of gift-card and fake-boss scams, but not "are you available for lunch / on Tuesday".
  /\b(are you available(?!\s+(for\s+(an?\s+)?(quick\s+)?(lunch|coffee|dinner|breakfast|drinks?|call|chat|meeting|interview|catch[- ]?up)|on\s+(the\s+)?(\d|mon|tue|wed|thu|fri|sat|sun)|tomorrow|next\s|this\s+(week|mon|tue|wed|thu|fri|sat|sun)|to\s+(meet|talk|chat|join)))|quick favou?r|are you at your desk)\b/i,
];

const DOMAIN_IN_TEXT_RE = /\b((?:[a-z0-9-]{1,63}\.){1,10}[a-z]{2,63})\b/gi;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentionsBrand = (text: string) =>
  BRANDS.filter((b) => b.keywords.some((k) => new RegExp(`\\b${escapeRe(k)}\\b`, "i").test(text)));

function linkUrlScore(s: UrlSignals): number {
  let n = 0;
  // Legitimate email almost never links a raw public IP, so it scores higher here than on a page (2).
  if (s.isIp && !s.privateNetwork) n += 3;
  if (s.isPunycode) n += 2;
  if (s.brandsInHost.length) n += 3;
  if (s.hasAt) n += 2;
  if (s.subdomainDepth >= 4) n += 1;
  if (s.hostname.length > 40) n += 1;
  if (s.hyphenCount >= 3) n += 1;
  if (s.suspiciousTld) n += 1;
  return n;
}

/** Distinctive labels of the org's domains ("acme" from "acme.com"), 4+ characters. */
function orgTokens(orgDomains: string[]): string[] {
  return orgDomains.map((d) => d.toLowerCase().split(".")[0]).filter((t) => t.length >= 4);
}

/** The name with look-alike characters read as the letters they imitate: c0rp -> corp, acrne -> acme. */
function lookalikeReadings(s: string): string[] {
  const swap = (x: string) => x.replace(/0/g, "o").replace(/3/g, "e").replace(/5/g, "s").replace(/vv/g, "w");
  const digits = [swap(s).replace(/1/g, "l"), swap(s).replace(/1/g, "i")]; // 1 stands in for either letter
  return [s, ...digits, ...digits.map((x) => x.replace(/rn/g, "m"))];
}

/** A host that carries the org's name, or an imitation of it, but isn't one of its domains (acme-helpdesk.net, acme-c0rp.com). */
function looksLikeOrg(host: string, orgDomains: string[]): boolean {
  if (!host || isOrgHost(host, orgDomains)) return false;
  // acme.com.evil.example: the real domain, used as a subdomain of someone else's site.
  if (orgDomains.some((d) => `.${host}`.includes(`.${d.toLowerCase()}.`))) return true;
  const readings = lookalikeReadings(registrableDomain(host));
  return orgTokens(orgDomains).some((t) => readings.some((r) => r.includes(t)));
}

function isOrgHost(host: string, orgDomains: string[]): boolean {
  const reg = registrableDomain(host);
  return orgDomains.some((d) => reg === d.toLowerCase());
}

function linkFeature(href: string, text: string, orgDomains: string[]): LinkFeature {
  let url: URL | null = null;
  try {
    url = new URL(href);
  } catch {
    // keep null
  }
  const host = url?.hostname.toLowerCase() ?? "";
  const reg = host ? registrableDomain(host) : "";
  const signals = url ? urlSignals(url) : null;
  const domainsInText = [...text.matchAll(DOMAIN_IN_TEXT_RE)].map((m) => registrableDomain(m[1].toLowerCase()));
  const brandsInText = host ? mentionsBrand(text).filter((b) => !brandOwnsHost(b, host)) : [];
  return {
    href,
    text,
    host,
    registrableDomain: reg,
    internal: host !== "" && isOrgHost(host, orgDomains),
    signals,
    urlScore: signals ? linkUrlScore(signals) : 0,
    textMismatch: host !== "" && (domainsInText.some((d) => d !== reg) || brandsInText.length > 0),
    shortener: SHORTENERS.has(reg) || SHORTENERS.has(host),
  };
}

// A sender domain is attacker text: "x@%" or "x@[::" is not a valid host, and must not
// throw and stop the whole triage. Unparseable means no domain signals.
function senderUrlSignals(domain: string): UrlSignals | null {
  try {
    return urlSignals(new URL(`https://${domain}/`));
  } catch {
    return null;
  }
}

export function extractFeatures(input: ReportInput, opts: FeatureOptions = {}): ReportFeatures {
  const orgDomains = opts.orgDomains ?? [];
  const parsed = parseReport(input);
  const from = parsed.from;
  const senderDomain = from?.domain ?? "";
  const senderSignals = senderDomain ? senderUrlSignals(senderDomain) : null;
  const internalSender = senderDomain !== "" && isOrgHost(senderDomain, orgDomains);
  const freeMailSender = FREE_MAIL.has(registrableDomain(senderDomain));

  const displayNameClaims: string[] = [];
  if (from?.displayName) {
    for (const b of mentionsBrand(from.displayName)) if (!brandOwnsHost(b, senderDomain)) displayNameClaims.push(b.name);
    const role = from.displayName.match(ROLE_RE);
    if (role && !internalSender) displayNameClaims.push(role[0]);
  }

  const links = parsed.links.map((l) => linkFeature(l.href, l.text, orgDomains));
  // Brand mismatch needs something to compare against: the sender, else the links.
  const hostForBrand = senderDomain || links.find((l) => l.host)?.host || "";
  const haystack = `${parsed.subject}\n${parsed.body}`;
  const text = hostForBrand
    ? textSignals(parsed.subject, parsed.body, hostForBrand)
    : { ...textSignals(parsed.subject, parsed.body, "invalid."), brandMismatch: [] };
  // Links to the brand's own site (a real PayPal email links paypal.com) back the claim up.
  text.brandMismatch = text.brandMismatch.filter((name) => {
    const brand = BRANDS.find((b) => b.name === name);
    return !(brand && senderDomain === "" && links.some((l) => l.host && brandOwnsHost(brand, l.host)));
  });

  // Phish Guard counts a callback script only on a page posing as a brand. In email, a
  // "billing department" writing from a free mailbox (or a display name it can't back up)
  // is the same tell, and covers brands the list doesn't know (Norton, Geek Squad).
  if (!text.scamPatterns.includes("callback-scam") && hasCallbackScript(haystack) && (freeMailSender || displayNameClaims.length)) {
    text.scamPatterns.push("callback-scam");
  }

  const riskyAttachments = parsed.attachments.filter((a) => RISKY_ATTACHMENT_RE.test(a));
  const credentialRequest = CREDENTIAL_RE.some((r) => r.test(haystack));
  const paymentPressure = PAYMENT_RE.some((r) => r.test(haystack));

  const reasons: ReportReason[] = [];
  let score = 0;
  const add = (code: ReportReason, points: number) => {
    reasons.push(code);
    score += points;
  };

  if (senderSignals && !internalSender && (senderSignals.brandsInHost.length || senderSignals.isPunycode)) add("sender-lookalike", 3);
  if (senderSignals && !internalSender && senderSignals.suspiciousTld) add("sender-odd-domain", 1);
  // Lookalikes of the company's own domain, the main tool of internal-IT and HR phishing
  // and of executive fraud. Brand lists can't know them, the org's domain list can.
  if (looksLikeOrg(senderDomain, orgDomains) || links.some((l) => looksLikeOrg(l.host, orgDomains))) add("org-lookalike", 3);
  if (displayNameClaims.length) add("display-name-spoof", 3);
  const replyDomain = parsed.replyTo ? registrableDomain(parsed.replyTo.domain) : "";
  if (replyDomain && senderDomain && replyDomain !== registrableDomain(senderDomain)) add("reply-to-mismatch", 2);
  const { spf, dkim, dmarc } = parsed.auth;
  if (dmarc === "fail" || spf === "fail" || dkim === "fail") add("auth-fail", 3);
  else if (spf === "softfail") add("auth-softfail", 1);

  const external = links.filter((l) => !l.internal);
  if (external.some((l) => l.textMismatch)) add("link-text-mismatch", 3);
  const worstLink = Math.max(0, ...external.map((l) => l.urlScore));
  if (worstLink >= 3) add("risky-link", 3);
  else if (worstLink > 0 || external.some((l) => l.shortener)) add("odd-link", 1);

  if (credentialRequest) add("credential-request", 2);
  if (paymentPressure) add("payment-pressure", 2);
  // Companies don't ask for bank changes, gift cards or passwords from a personal mailbox.
  if (freeMailSender && (paymentPressure || credentialRequest)) add("free-mail-request", 3);
  // HTML, SVG, disk images and scripts are rarely sent legitimately and are a top phishing
  // and malware carrier, so one alone is enough to flag (score 4 = suspicious).
  if (riskyAttachments.length) add("risky-attachment", 4);
  if (text.brandMismatch.length && !internalSender) add("brand-text-mismatch", 2);
  if (text.urgencyHits.length) add("urgency-language", Math.min(text.urgencyHits.length, 3));
  for (const p of text.scamPatterns) add(p, 3);
  if (text.contactPressure) add("contact-pressure", 0);
  // Nothing to judge (an empty request, or only "see attached"): a person has to look.
  // "Safe, 80%" would be false reassurance for an email nobody has seen.
  if (!from && parsed.links.length === 0 && parsed.attachments.length === 0 && parsed.body.replace(/\s+/g, " ").trim().length < 40) add("too-little-content", 4);

  const aiInstructions = hasAiInstructions(`${haystack}\n${normalizePaste(input.text.slice(0, 64_000))}\n${from?.displayName ?? ""}\n${parsed.links.map((l) => l.text).join("\n")}`);
  if (aiInstructions) add("ai-instructions", 4);

  // A message from the organization's own domain that passed DMARC is very unlikely to be
  // spoofed; it can still be a compromised account, so this lowers the score, not to zero.
  // Pasted headers are sender-controlled text, so an email that also tries to instruct an AI
  // gets no credit for them: otherwise one forged "dmarc=pass" line would buy a "safe".
  if (internalSender && dmarc === "pass" && !aiInstructions) add("verified-internal", -3);

  return {
    subject: parsed.subject,
    subjectFromEmail: parsed.subjectFromEmail,
    from,
    replyTo: parsed.replyTo,
    auth: parsed.auth,
    senderSignals,
    displayNameClaims,
    freeMailSender,
    internalSender,
    links,
    attachments: parsed.attachments,
    riskyAttachments,
    text,
    credentialRequest,
    paymentPressure,
    textSnippet: parsed.body.slice(0, SNIPPET_CHARS),
    // An email that tries to instruct an AI is never called safe, whatever else it scores.
    score: aiInstructions ? Math.max(4, score) : Math.max(0, score),
    reasons,
  };
}
