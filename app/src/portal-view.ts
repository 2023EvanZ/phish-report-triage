// What the reporter sees in the panel on their portal request. Pure, so it's unit-tested
// and shared by the resolver. Customers get the verdict in plain language and advice;
// never the evidence, the links or how the model was used.

import type { Campaign } from "./core/campaign";
import type { Verdict } from "./core/index";
import type { TriageRecord } from "./writeback";

export interface PortalView {
  appearance: "information" | "warning" | "error" | "success";
  title: string;
  lines: string[];
  /** True until the report has been triaged. */
  pending: boolean;
  /** Other people who reported the same email (0 when none or unknown). */
  othersReported: number;
  /** Offer the "did you already do anything with it?" choices (not on safe or pending reports). */
  askInteraction?: boolean;
}

const VIEW: Record<Verdict, Omit<PortalView, "othersReported" | "pending">> = {
  phishing: {
    appearance: "error",
    title: "This email is very likely phishing",
    lines: [
      "Delete it, and don't click its links, open its attachments or reply.",
      "If you already clicked, entered your password or opened an attachment, add a comment on this request right away.",
    ],
  },
  suspicious: {
    appearance: "warning",
    title: "This email has warning signs",
    lines: ["Someone from the help desk will review it. Until then, don't click its links, open its attachments or reply."],
  },
  safe: {
    appearance: "success",
    title: "No signs of phishing found",
    lines: ["The help desk will confirm. If you're still unsure, don't act on the email yet: add a comment on this request."],
  },
};

// Once an agent has reviewed the report, the reporter hears it from the help desk.
const REVIEWED: Record<Verdict, Omit<PortalView, "othersReported" | "pending">> = {
  phishing: {
    appearance: "error",
    title: "The help desk confirmed this email is phishing",
    lines: [
      "Delete it, and don't click its links, open its attachments or reply.",
      "If you already clicked, entered your password or opened an attachment, add a comment on this request right away.",
    ],
  },
  suspicious: {
    appearance: "warning",
    title: "The help desk is still checking this email",
    lines: ["Until they reply, don't click its links, open its attachments or reply to it."],
  },
  safe: {
    appearance: "success",
    title: "The help desk checked this email: it isn't phishing",
    lines: ["You can treat it as a normal email. Thanks for reporting it."],
  },
};

export function portalView(record: TriageRecord | null, campaign: Campaign | null): PortalView {
  if (!record) {
    return { appearance: "information", title: "Checking your report", lines: ["This usually takes under a minute. Until then, don't click anything in the email."], othersReported: 0, pending: true };
  }
  const others = campaign ? Math.max(0, campaign.members.length - 1) : 0;
  const askInteraction = record.verdict !== "safe";
  if (record.review) {
    const view = REVIEWED[record.verdict];
    return { ...view, lines: [...view.lines], othersReported: others, pending: false, askInteraction };
  }
  if (record.reasons.includes("too-little-content")) {
    return {
      appearance: "warning",
      title: "We couldn't see the email",
      lines: ["Add a comment on this request with the email pasted in (sender, subject and text) so the help desk can check it. Until then, don't click anything in it."],
      othersReported: others,
      pending: false,
      askInteraction: true,
    };
  }
  const view = VIEW[record.verdict];
  return { ...view, lines: [...view.lines], othersReported: others, pending: false, askInteraction };
}
