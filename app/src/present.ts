// How a verdict is written onto the ticket: an internal comment (ADF), labels and a
// priority. Pure functions, so the exact output is unit-tested. Reported links are always
// defanged (hxxps://evil[.]example) and never rendered as clickable links.

import type { EscalationDecision, ReportFeatures, TriageResult, Verdict } from "./core/index";
import { playbookFor } from "./playbooks";

export const LABEL_PREFIX = "phish-triage-";
export const ALL_LABELS = (["phishing", "suspicious", "safe"] as const).map((v) => `${LABEL_PREFIX}${v}`);
export const labelFor = (v: Verdict) => `${LABEL_PREFIX}${v}`;

/** Priority to set per verdict; null leaves the ticket's priority alone. */
export const PRIORITY_FOR: Record<Verdict, string | null> = { phishing: "High", suspicious: "Medium", safe: null };

const PRIORITY_RANK: Record<string, number> = {
  blocker: 5, critical: 5, highest: 5, urgent: 5, p1: 5,
  high: 4, major: 4, p2: 4,
  medium: 3, normal: 3, p3: 3,
  low: 2, minor: 2, p4: 2,
  lowest: 1, trivial: 1, p5: 1,
};

/** Only ever raise priority: a ticket someone already set to Critical stays Critical. */
export function shouldSetPriority(current: string | null | undefined, target: string): boolean {
  if (!current) return true;
  const cur = PRIORITY_RANK[current.trim().toLowerCase()];
  if (cur === undefined) return false; // a custom scheme we can't rank: leave it to people
  return cur < (PRIORITY_RANK[target.toLowerCase()] ?? 0);
}

const TITLE: Record<Verdict, string> = {
  phishing: "Phishing",
  suspicious: "Suspicious: needs a person to check",
  safe: "Looks legitimate",
};

const PANEL: Record<Verdict, "error" | "warning" | "success"> = { phishing: "error", suspicious: "warning", safe: "success" };

/** hxxps://login[.]evil[.]example/path, safe to paste anywhere. */
export function defang(url: string): string {
  return url
    .replace(/^http/i, (m) => (m[0] === "H" ? "HXXP" : "hxxp"))
    .replace(/^(hxxps?:\/\/)([^/?#]+)/i, (_, scheme: string, host: string) => scheme + host.replace(/\./g, "[.]"));
}

const defangDomain = (d: string) => d.replace(/\./g, "[.]");
/** Sender-controlled text in the comment is capped so a crafted email can't bloat or break it. */
export const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s);

// ---------------------------------------------------------------- ADF helpers

type Node = Record<string, unknown>;
const text = (t: string, marks?: string[]): Node => (marks?.length ? { type: "text", text: t, marks: marks.map((m) => ({ type: m })) } : { type: "text", text: t });
const para = (...content: Node[]): Node => ({ type: "paragraph", content });
const heading = (t: string): Node => ({ type: "heading", attrs: { level: 4 }, content: [text(t)] });
const bullets = (items: Node[][]): Node => ({ type: "bulletList", content: items.map((c) => ({ type: "listItem", content: [para(...c)] })) });

function evidence(f: ReportFeatures): Node[][] {
  const items: Node[][] = [];
  if (f.from) {
    items.push([text("Sender: ", ["strong"]), text(clip(defangDomain(f.from.address), 200), ["code"]), ...(f.from.displayName ? [text(` (shown as "${clip(f.from.displayName, 80)}")`)] : [])]);
  }
  if (f.replyTo) items.push([text("Replies go to: ", ["strong"]), text(clip(defangDomain(f.replyTo.address), 200), ["code"])]);
  const { spf, dkim, dmarc } = f.auth;
  if ([spf, dkim, dmarc].some((r) => r !== "unknown")) items.push([text("Authentication (as written in the pasted headers, not verified): ", ["strong"]), text(`SPF ${spf}, DKIM ${dkim}, DMARC ${dmarc}`)]);
  for (const l of f.links.slice(0, 5)) {
    const flags = [l.internal ? "your domain" : "", l.textMismatch ? "text shows another site" : "", l.urlScore >= 3 ? "lookalike or disguised address" : "", l.shortener ? "URL shortener" : ""].filter(Boolean);
    items.push([
      text("Link: ", ["strong"]),
      text(clip(defang(l.href), 200), ["code"]),
      ...(l.text ? [text(` shown as "${l.text.slice(0, 80)}"`)] : []),
      ...(flags.length ? [text(` (${flags.join(", ")})`, ["em"])] : []),
    ]);
  }
  if (f.links.length > 5) items.push([text(`…and ${f.links.length - 5} more links`)]);
  if (f.attachments.length) {
    items.push([text("Attachments: ", ["strong"]), text(clip(f.attachments.slice(0, 10).map((a) => clip(a, 80)).join(", "), 600), ["code"]), ...(f.riskyAttachments.length ? [text(" (risky type)", ["em"])] : [])]);
  }
  return items;
}

export interface CheckDetails {
  escalation: EscalationDecision;
  /** True when a model was asked (day 5). */
  modelUsed: boolean;
  /** True when the model was wanted but unavailable. */
  modelUnavailable?: boolean;
  /** Set when the report joined (or started) a campaign of matching reports. */
  campaign?: CampaignInfo;
}

export interface CampaignInfo {
  primaryKey: string;
  /** Reports in the campaign so far, this one included. */
  size: number;
}

const projectOf = (key: string) => key.replace(/-\d+$/, "");
/** Tickets in another project may be hidden from this ticket's readers, so comments don't name them. */
const otherProject = (a: string, b: string) => a !== "" && b !== "" && projectOf(a) !== projectOf(b);

function campaignLine(issueKey: string, c: CampaignInfo): Node {
  if (otherProject(issueKey, c.primaryKey)) {
    return para(text("Campaign: ", ["strong"]), text("this email was first reported in another project. If you can open that ticket, it's under this ticket's linked work items."));
  }
  if (c.primaryKey === issueKey) {
    return para(text("Campaign: ", ["strong"]), text(c.size > 1 ? `first of ${c.size} matching reports; later ones are linked to this ticket.` : "first report of this email; matching reports will be linked here."));
  }
  return para(text("Campaign: ", ["strong"]), text(`${c.size} matching reports so far. Work it on `), text(c.primaryKey, ["strong"]), text(", the first report; this ticket is linked to it."));
}

function howChecked(d: CheckDetails, noEmail: boolean): string {
  if (d.modelUsed) return "Checked by rules, then by a model on a redacted summary (names, email addresses and long numbers removed).";
  if (d.escalation.reason === "confident-phishing") return "Checked by rules only: the evidence was overwhelming. Nothing left Atlassian.";
  if (d.escalation.reason === "ai-instructions") return "Checked by rules only: the email contains instructions aimed at AI or automated filters, so it was never shown to a model. Nothing left Atlassian.";
  if (d.escalation.reason === "no-signals" && noEmail) return "Checked by rules only: nothing in the report to analyze. Nothing left Atlassian.";
  return d.modelUnavailable
    ? "Checked by rules only; the model was unavailable, so this is the rules' verdict. Nothing left Atlassian."
    : "Checked by rules only. Nothing left Atlassian.";
}

export function buildComment(result: TriageResult, f: ReportFeatures, details: CheckDetails, issueKey = ""): Node {
  const content: Node[] = [
    {
      type: "panel",
      attrs: { panelType: PANEL[result.verdict] },
      content: [para(text("Phish Report Triage: ", ["strong"]), text(`${TITLE[result.verdict]} (confidence ${Math.round(result.confidence * 100)}%)`))],
    },
  ];
  if (details.campaign) content.push(campaignLine(issueKey, details.campaign));
  content.push(heading("Why"), bullets(result.reasons.map((r) => [text(r)])));
  const ev = evidence(f);
  if (ev.length) content.push(heading("Evidence"), bullets(ev));
  const playbook = playbookFor(result.verdict, f.reasons);
  if (playbook.scenarios.length) content.push(para(text("Looks like: ", ["strong"]), text(playbook.scenarios.map((s) => s.label).join(", "))));
  content.push(heading("Next steps"), bullets(playbook.steps.map((s) => [text(s)])));
  content.push(para(text(howChecked(details, f.reasons.includes("too-little-content")), ["em"])));
  return { type: "doc", version: 1, content };
}

/** Internal note on the campaign's first ticket when another matching report arrives. */
export function buildCampaignNote(newKey: string, size: number, opts: { primaryKey?: string; linked?: boolean } = {}): Node {
  if (otherProject(newKey, opts.primaryKey ?? "")) {
    return { type: "doc", version: 1, content: [para(text("Phish Report Triage: ", ["strong"]), text("another report of this email arrived in another project."))] };
  }
  return { type: "doc", version: 1, content: [para(text("Phish Report Triage: ", ["strong"]), text("another report of this email arrived: "), text(newKey, ["strong"]), text(` (${size} reports so far).${opts.linked === false ? "" : " It is linked to this ticket."}`))] };
}

// ---------------------------------------------------------------- reporter reply

const REPLY: Record<Verdict, string[]> = {
  phishing: [
    "Thanks for reporting this. Our automatic check found that this email is very likely phishing.",
    "Please delete it, and don't click its links, open its attachments or reply to it.",
    "If you already clicked a link, entered your password or opened an attachment, reply here right away so we can secure your account.",
  ],
  suspicious: [
    "Thanks for reporting this. Our automatic check found some warning signs, so someone from the help desk will review it.",
    "Until then, please don't click its links, open its attachments or reply to it.",
    "If you already did, reply here right away.",
  ],
  safe: [
    "Thanks for reporting this. Our automatic check didn't find signs of phishing, and the help desk will confirm.",
    "If you're still unsure, don't act on the email yet: reply here and we'll take a look.",
  ],
};

/**
 * The public reply the reporter sees on the portal. Plain language, no evidence, no links
 * (the email's links must never become clickable on the ticket).
 */
export const NEED_CONTENT_REPLY = [
  "Thanks for reporting this. We couldn't see the email itself in your request, so we can't check it yet.",
  "Please reply here with the email pasted in (the sender, subject and text), or forward it to the help desk as an attachment.",
  "Until then, don't click its links, open its attachments or reply to it. If you already did, say so here right away.",
];

/** How every reporter reply opens; also how the app recognizes one it already sent. */
export const REPLY_OPENING = "Thanks for reporting this.";

export function buildReporterReply(verdict: Verdict, opts: { duplicate?: boolean; needsContent?: boolean } = {}): Node {
  const lines = opts.needsContent ? [...NEED_CONTENT_REPLY] : [...REPLY[verdict]];
  if (opts.duplicate) lines.push("Other people reported the same email, and the help desk is handling the reports together.");
  return { type: "doc", version: 1, content: lines.map((l) => para(text(l))) };
}
