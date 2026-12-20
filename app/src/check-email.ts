// "Check this email": an analyst pastes a suspicious email into Rovo chat (or an MCP client)
// and gets the rules' verdict on the spot, without raising a ticket. Rules only: nothing is
// stored, nothing leaves Atlassian, no Jira data is read, so there is nothing to permission-
// filter. Everything sender-controlled in the answer is defanged and length-capped, because
// the answer is shown in chat and pasted into other tools. Pure, for tests.

import { triageWithRules, REASON_PRIORITY, REASON_TEXT } from "./core/index";
import type { Verdict } from "./core/index";
import { clip, defang } from "./present";

/** Longer pastes are cut: a whole mailbox export isn't a phishing report. */
export const MAX_EMAIL_CHARS = 20_000;
const MIN_EMAIL_CHARS = 20;

export interface EmailCheck {
  verdict: Verdict;
  confidence: number;
  /** Every warning sign found, most telling first. */
  reasons: string[];
  evidence: {
    sender?: string;
    replyTo?: string;
    /** Copied from the pasted headers: anyone can type these, so they are not verified. */
    authentication?: string;
    links: string[];
    moreLinks?: number;
    attachments: string[];
  };
  nextSteps: string[];
  note: string;
}

export type CheckEmailResult = { ok: true; value: EmailCheck } | { ok: false; message: string };

const defangHost = (s: string) => s.replace(/\./g, "[.]");

const STEPS: Record<Verdict, string[]> = {
  phishing: [
    "Don't click its links or open its attachments.",
    "Block the sender domain and link sites at the mail gateway and web proxy, and search mailboxes for copies.",
    "If someone already clicked or signed in, reset their password and revoke their sessions.",
  ],
  suspicious: ["Have a person review it before anyone acts on it: check the sender's real address and where the links go (without opening them)."],
  safe: ["No strong warning signs. If it still feels off, check with the supposed sender through a channel you already know."],
};

export function checkEmail(raw: unknown, opts: { orgDomains?: string[] } = {}): CheckEmailResult {
  if (typeof raw !== "string" || raw.trim().length < MIN_EMAIL_CHARS) {
    return { ok: false, message: "Paste the suspicious email (ideally its headers, sender, subject and text) and I'll check it." };
  }
  const cut = raw.length > MAX_EMAIL_CHARS;
  const text = cut ? raw.slice(0, MAX_EMAIL_CHARS) : raw;
  const subject = /^subject:\s*(.+)$/im.exec(text)?.[1]?.trim() ?? "";
  const { features: f, rules } = triageWithRules({ summary: subject, text }, { orgDomains: opts.orgDomains ?? [] });

  const reasons = REASON_PRIORITY.filter((r) => f.reasons.includes(r)).map((r) => REASON_TEXT[r]);
  const { spf, dkim, dmarc } = f.auth;
  const evidence: EmailCheck["evidence"] = {
    ...(f.from ? { sender: clip(defangHost(f.from.address), 200) + (f.from.displayName ? ` (shown as "${clip(f.from.displayName, 80)}")` : "") } : {}),
    ...(f.replyTo ? { replyTo: clip(defangHost(f.replyTo.address), 200) } : {}),
    ...([spf, dkim, dmarc].some((r) => r !== "unknown") ? { authentication: `SPF ${spf}, DKIM ${dkim}, DMARC ${dmarc} (as written in the pasted headers, not verified)` } : {}),
    links: f.links.slice(0, 10).map((l) => clip(defang(l.href), 200)),
    ...(f.links.length > 10 ? { moreLinks: f.links.length - 10 } : {}),
    attachments: f.attachments.slice(0, 10).map((a) => clip(a, 80)),
  };
  return {
    ok: true,
    value: {
      verdict: rules.verdict,
      confidence: rules.confidence,
      reasons: reasons.length ? reasons : ["No strong warning signs found"],
      evidence,
      nextSteps: STEPS[rules.verdict],
      note:
        "Checked by rules only; nothing was stored and no ticket was created. Confidence is a heuristic, so have a person confirm before acting." +
        (cut ? ` Only the first ${MAX_EMAIL_CHARS.toLocaleString("en-US")} characters were checked.` : ""),
    },
  };
}

