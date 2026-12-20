// What an agent sees in the issue panel on a reported email. Built only from the
// permission-filtered insights (reportTriage, campaignFor), so the panel can never show
// more than the Rovo agent would. Pure, for tests.

import type { CampaignSummary, Lookup, ReportTriage } from "./insights";
import type { Verdict } from "./core/index";

export interface AnalystView {
  state: "triaged" | "pending" | "not-a-report";
  verdict?: Verdict;
  /** Lozenge appearance for the verdict. */
  appearance?: "removed" | "moved" | "success" | "default";
  headline: string;
  confidenceText?: string;
  reasons: string[];
  checkedText?: string;
  campaign?: {
    reports: number;
    tickets: string[];
    complete: boolean;
    firstSeen?: string;
    lastSeen?: string;
    indicators: { label: string; values: string[] }[];
    note?: string;
  };
  nextSteps: string[];
}

const HEADLINE: Record<Verdict, string> = {
  phishing: "The automatic check rated this report phishing",
  suspicious: "The automatic check found warning signs",
  safe: "The automatic check found no strong warning signs",
};
const APPEARANCE: Record<Verdict, AnalystView["appearance"]> = { phishing: "removed", suspicious: "moved", safe: "success" };

const STEPS: Record<Verdict, string[]> = {
  phishing: [
    "Block the sender domains and link sites at the mail gateway and web proxy.",
    "Search mailboxes for the sender or subject and remove copies.",
    "Ask the reporter whether they clicked, signed in or opened an attachment; if so, reset their password and revoke sessions.",
  ],
  suspicious: [
    "Review the email: check the sender's real address and where the links go (don't open them).",
    "If it is phishing, block the sender and link sites, then set the priority up.",
  ],
  safe: ["Confirm with a quick look, then resolve and thank the reporter."],
};

const MAX_TICKETS_SHOWN = 15;

function campaignView(c: CampaignSummary): NonNullable<AnalystView["campaign"]> {
  const ind = c.indicators;
  const groups = ind
    ? [
        { label: "Senders", values: ind.senders },
        { label: "Sender domains", values: ind.senderDomains },
        { label: "Link sites", values: ind.linkSites },
        { label: "Short links", values: ind.shortLinks },
        { label: "Subjects", values: ind.subjects },
      ].filter((g) => g.values.length)
    : [];
  return {
    reports: c.reports,
    tickets: c.tickets.slice(0, MAX_TICKETS_SHOWN),
    complete: c.complete,
    firstSeen: c.firstSeen,
    lastSeen: c.lastSeen,
    indicators: groups,
    note: c.note ?? (c.tickets.length > MAX_TICKETS_SHOWN ? `Showing ${MAX_TICKETS_SHOWN} of ${c.tickets.length} tickets.` : undefined),
  };
}

export function analystView(
  triage: Lookup<ReportTriage>,
  campaign: Lookup<CampaignSummary> | null,
  opts: { inScope: boolean },
): AnalystView {
  if (!triage.found) {
    return opts.inScope
      ? { state: "pending", headline: "Checking this report. The verdict usually lands within a minute.", reasons: [], nextSteps: [] }
      : { state: "not-a-report", headline: "This isn't a phishing report, so the app hasn't checked it.", reasons: [], nextSteps: [] };
  }
  const t = triage.value;
  const view: AnalystView = {
    state: "triaged",
    verdict: t.verdict,
    appearance: APPEARANCE[t.verdict],
    headline: HEADLINE[t.verdict],
    confidenceText: `Heuristic confidence ${Math.round(t.confidence * 100)}%, checked by ${t.checkedBy}`,
    reasons: t.reasons,
    checkedText: t.triagedAt,
    nextSteps: [...STEPS[t.verdict], "Comments on this ticket keep the full audit trail."],
  };
  if (campaign?.found && campaign.value.tickets.length > 0 && (campaign.value.reports > 1 || !campaign.value.complete)) {
    view.campaign = campaignView(campaign.value);
  }
  return view;
}
