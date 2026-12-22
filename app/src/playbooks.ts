// Response steps matched to the kind of scam, not just the verdict. A password lure, a fake
// bank-detail change and a malicious attachment all rate "phishing", but each needs a different
// response. Scenarios come from reason codes the rules already produce, so nothing about the
// verdict changes. Steps are conditional ("If someone entered a password...") because a report
// shows what the email tried, not what the recipient did. Pure, shared by the ticket comment,
// the issue panel, the Rovo/MCP answers and "check this email".

import type { Verdict } from "./core/index";

export type Scenario = "no-content" | "credentials" | "payment" | "attachment" | "callback" | "crypto";

export const SCENARIO_LABEL: Record<Scenario, string> = {
  "no-content": "Email missing from the report",
  credentials: "Password or code theft",
  payment: "Payment or bank-detail fraud",
  attachment: "Malicious attachment",
  callback: "Phone or chat scam",
  crypto: "Crypto scam",
};

// Most urgent first: the order steps are listed in.
const TRIGGERS: [Scenario, readonly string[]][] = [
  ["no-content", ["too-little-content"]],
  ["payment", ["payment-pressure", "free-mail-request"]],
  ["credentials", ["credential-request"]],
  ["attachment", ["risky-attachment"]],
  ["callback", ["callback-scam", "tech-support-pitch", "contact-pressure"]],
  ["crypto", ["crypto-giveaway", "seed-phrase-request"]],
];

export function scenariosFor(reasonCodes: readonly string[]): Scenario[] {
  return TRIGGERS.filter(([, codes]) => codes.some((c) => reasonCodes.includes(c))).map(([s]) => s);
}

const SCENARIO_STEPS: Record<Scenario, string> = {
  "no-content": "Ask the reporter to paste the email (sender, subject and text) or forward it as an attachment: nothing can be judged until then.",
  payment:
    "Don't pay anything or change bank details on the strength of this email. Confirm with the supposed requester by phone, on a number you already have, and warn payroll or finance to watch for the same request.",
  credentials:
    "If anyone entered a password or code on the linked page: reset it, sign them out everywhere, and check their account for new sign-in methods or mail-forwarding rules.",
  attachment: "If anyone opened the attachment: take their device off the network and scan it for malware before it's used again.",
  callback: "Tell the reporter not to call the number or reply on chat. If someone already did and allowed remote access, treat that device as compromised.",
  crypto: "Never share a wallet recovery phrase. If one was shared, move any funds to a new wallet straight away.",
};

const LEAD: Record<Verdict, string[]> = {
  phishing: [
    "Block the sender and the link sites at the mail gateway and web proxy. Block the whole sender domain only if it isn't a shared service such as gmail.com.",
    "Search mailboxes for the sender or subject and remove copies.",
  ],
  suspicious: ["Review the email before replying: check the sender's real address and where the links go (without opening them)."],
  safe: ["Confirm with a quick look, then resolve and thank the reporter."],
};

/** Used when a flagged email fits no specific scenario. */
const GENERIC = "Ask the reporter whether they clicked a link, entered anything or opened an attachment, and follow up on what they say.";

export interface Playbook {
  scenarios: { id: Scenario; label: string }[];
  steps: string[];
}

/** The analyst's next steps for a report with this verdict and these reason codes. */
export function playbookFor(verdict: Verdict, reasonCodes: readonly string[]): Playbook {
  const found = scenariosFor(reasonCodes);
  const scenarios = found.map((id) => ({ id, label: SCENARIO_LABEL[id] }));
  if (found.includes("no-content")) return { scenarios, steps: [SCENARIO_STEPS["no-content"]] };
  if (verdict === "safe") return { scenarios: [], steps: [...LEAD.safe] };
  const specific = found.map((s) => SCENARIO_STEPS[s]);
  const steps = [...LEAD[verdict], ...(specific.length ? specific : [GENERIC])];
  if (verdict === "suspicious") steps.push("If it turns out to be phishing, block the sender and link sites, then change the verdict in the Phish check panel.");
  return { scenarios, steps };
}
