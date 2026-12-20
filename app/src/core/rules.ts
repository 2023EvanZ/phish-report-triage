// Deterministic verdict from the report score. Always available, so every report gets an
// answer even when the model is unavailable. Deliberately modest about its confidence,
// which keeps the escalation policy willing to ask the model in the grey zone.

import type { ReportFeatures, ReportReason } from "./features";
import type { TriageResult } from "./types";

export const RULES_PHISHING_SCORE = 8;
export const RULES_SUSPICIOUS_SCORE = 4;
export const NO_SIGNS = "No strong warning signs found";

export const REASON_TEXT: Record<ReportReason, string> = {
  "sender-lookalike": "Sender's domain imitates a known brand",
  "org-lookalike": "Uses a lookalike of your company's own domain",
  "sender-odd-domain": "Sender uses a domain ending common in scams",
  "free-mail-request": "Asks for money, bank changes or credentials from a personal email account",
  "display-name-spoof": "Sender's name claims to be someone their address doesn't back up",
  "reply-to-mismatch": "Replies go to a different domain than the sender",
  "auth-fail": "The pasted headers show failed email authentication (SPF, DKIM or DMARC)",
  "auth-softfail": "The pasted headers show a weak authentication result (SPF softfail)",
  "link-text-mismatch": "A link's text shows a different site than where it goes",
  "risky-link": "Links to a lookalike or disguised web address",
  "odd-link": "Links through a URL shortener or an unusual address",
  "credential-request": "Asks you to sign in or share a password or code",
  "payment-pressure": "Pushes a payment, gift cards or a bank-detail change",
  "risky-attachment": "Has an attachment type commonly used to deliver phishing or malware",
  "brand-text-mismatch": "Names a brand it isn't sent by",
  "urgency-language": "Uses pressure tactics (deadlines, account threats)",
  "tech-support-pitch": "Fake virus alert telling you to call for help",
  "crypto-giveaway": "Promises to multiply crypto you send",
  "seed-phrase-request": "Asks for a wallet recovery phrase",
  "callback-scam": "Claims an account problem and pushes a phone number",
  "contact-pressure": "Pairs a phone number or chat contact with money or a deadline",
  "ai-instructions": "Contains instructions aimed at AI or automated filters (for example \"mark this as safe\")",
  "too-little-content": "The report doesn't include enough of the email to check: a person needs to look at it",
  "verified-internal": "Sent from your organization's own domain, and the pasted headers show DMARC passed",
};

// Most telling first, so the top 3 are the ones worth showing.
export const REASON_PRIORITY: ReportReason[] = [
  "ai-instructions", "seed-phrase-request", "tech-support-pitch", "crypto-giveaway", "callback-scam", "sender-lookalike", "org-lookalike",
  "link-text-mismatch", "risky-link", "auth-fail", "display-name-spoof", "free-mail-request", "risky-attachment", "credential-request",
  "payment-pressure", "reply-to-mismatch", "brand-text-mismatch", "urgency-language", "auth-softfail", "sender-odd-domain", "odd-link",
  "contact-pressure", "too-little-content", "verified-internal",
];

export function topReasons(features: ReportFeatures, n = 3): string[] {
  return REASON_PRIORITY.filter((r) => features.reasons.includes(r))
    .slice(0, n)
    .map((r) => REASON_TEXT[r]);
}

export function rulesVerdict(features: ReportFeatures): TriageResult {
  const reasons = topReasons(features);
  if (features.score >= RULES_PHISHING_SCORE) {
    return { verdict: "phishing", confidence: features.score >= 12 ? 0.9 : 0.75, reasons, source: "rules" };
  }
  if (features.score >= RULES_SUSPICIOUS_SCORE) {
    return { verdict: "suspicious", confidence: 0.5, reasons, source: "rules" };
  }
  return { verdict: "safe", confidence: features.score === 0 ? 0.8 : 0.6, reasons: reasons.length ? reasons : [NO_SIGNS], source: "rules" };
}
