// What an agent sees in the issue panel on a reported email. Built only from the
// permission-filtered insights (reportTriage, campaignFor), so the panel can never show
// more than the Rovo agent would. Pure, for tests.

import type { CampaignSummary, Lookup, ReportTriage } from "./insights";
import type { Verdict } from "./core/index";

export interface AnalystView {
  state: "triaged" | "pending" | "not-a-report";
  verdict?: Verdict;
  /** Banner colour for the verdict. */
  appearance?: "error" | "warning" | "success";
  /** Banner title: the verdict and the kind of scam, or the status while there's no verdict. */
  headline: string;
  /** One sentence under the title: who rated it. */
  summary?: string;
  confidenceText?: string;
  reasons: string[];
  checkedText?: string;
  /** When an agent confirmed or changed the verdict (ISO time). */
  reviewText?: string;
  /** Review buttons to offer: the verdicts an agent can set from here. */
  actions: { verdict: Verdict; label: string; primary: boolean }[];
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

const TITLE: Record<Verdict, string> = { phishing: "Phishing", suspicious: "Suspicious", safe: "No strong warning signs" };
const SUMMARY: Record<Verdict, string> = {
  phishing: "The automatic check rated this report phishing.",
  suspicious: "The automatic check found warning signs.",
  safe: "The automatic check rated this report safe.",
};
const REVIEWED_HEADLINE: Record<Verdict, string> = {
  phishing: "The help desk confirmed this report is phishing",
  suspicious: "The help desk marked this report for more checking",
  safe: "The help desk checked this report: not phishing",
};
/** "Password or code theft" -> "password or code theft", to follow a colon. */
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const actionLabel = (v: Verdict, confirms: boolean) => (v === "suspicious" ? "Investigate" : `${confirms ? "Confirm" : "Mark"} ${v}`);

/** Before review: confirm the current verdict (the primary button) or change it. After: change it again. */
export function reviewActions(current: Verdict, reviewed: boolean): AnalystView["actions"] {
  const order: Verdict[] = ["phishing", "suspicious", "safe"];
  return order
    .filter((v) => !(reviewed && v === current))
    .map((v) => ({ verdict: v, label: actionLabel(v, v === current), primary: v === current }));
}

const APPEARANCE: Record<Verdict, AnalystView["appearance"]> = { phishing: "error", suspicious: "warning", safe: "success" };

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
      ? { state: "pending", headline: "Checking this report. The verdict usually lands within a minute.", reasons: [], nextSteps: [], actions: [] }
      : { state: "not-a-report", headline: "This isn't a phishing report, so the app hasn't checked it.", reasons: [], nextSteps: [], actions: [] };
  }
  const t = triage.value;
  const kinds = t.scenarios.map(lowerFirst).join(", ");
  const view: AnalystView = {
    state: "triaged",
    verdict: t.verdict,
    appearance: APPEARANCE[t.verdict],
    headline: t.review ? REVIEWED_HEADLINE[t.verdict] : `${TITLE[t.verdict]}${kinds ? `: ${kinds}` : ""}`,
    ...(t.review ? (kinds ? { summary: `Warning signs point to ${kinds}.` } : {}) : { summary: SUMMARY[t.verdict] }),
    confidenceText: t.review
      ? `The automatic check had rated it ${t.review.automaticVerdict} (heuristic confidence ${Math.round(t.confidence * 100)}%)`
      : `Heuristic confidence ${Math.round(t.confidence * 100)}%`,
    ...(t.review ? { reviewText: t.review.at } : {}),
    actions: reviewActions(t.verdict, !!t.review),
    reasons: t.reasons,
    checkedText: t.triagedAt,
    nextSteps: t.nextSteps,
  };
  if (campaign?.found && campaign.value.tickets.length > 0 && (campaign.value.reports > 1 || !campaign.value.complete)) {
    view.campaign = campaignView(campaign.value);
  }
  return view;
}
