// The "needs review" queue: flagged reports no person has looked at yet, so an analyst can
// see at a glance what still needs a decision. The candidate tickets come from a Jira search
// run as the viewing user (open tickets the app labelled phishing or suspicious), so the
// queue only ever lists tickets that user can open; the app's stored verdicts then say which
// were reviewed. Pure, for tests.

import { REASON_PRIORITY, REASON_TEXT } from "./core/index";
import type { ReportReason, Verdict } from "./core/index";
import { playbookFor } from "./playbooks";
import { clip } from "./present";
import type { TriageRecord } from "./writeback";

/** Open tickets carrying the app's phishing or suspicious label, oldest first. */
export const QUEUE_JQL = 'labels in ("phish-triage-phishing", "phish-triage-suspicious") AND statusCategory != Done ORDER BY created ASC';
export const QUEUE_PAGE_SIZE = 100;

export interface QueueIssue {
  key: string;
  summary: string;
}

export interface QueueItem {
  key: string;
  summary: string;
  verdict: Verdict;
  /** The most telling warning sign. */
  reason: string;
  /** What kind of scam it looks like, when the signs say. */
  looksLike?: string;
  triagedAt: string;
  inCampaign: boolean;
}

export interface ReviewQueue {
  /** Flagged reports awaiting a verdict review: phishing first, then oldest first. */
  decide: QueueItem[];
  /** Reports where the reporter didn't include the email: someone has to ask for it. */
  needEmail: QueueItem[];
  note?: string;
}

const SEVERITY: Record<Verdict, number> = { phishing: 2, suspicious: 1, safe: 0 };
const NOT_A_SIGN: string[] = ["too-little-content", "verified-internal"];

function topReason(codes: string[]): string {
  const code = REASON_PRIORITY.find((r) => codes.includes(r) && !NOT_A_SIGN.includes(r));
  return code ? REASON_TEXT[code as ReportReason] : "No single strong sign; see the ticket";
}

export function buildQueue(issues: QueueIssue[], records: Map<string, TriageRecord | null>, opts: { truncated: boolean }): ReviewQueue {
  const decide: QueueItem[] = [];
  const needEmail: QueueItem[] = [];
  for (const issue of issues) {
    const r = records.get(issue.key);
    // No record (expired, or labelled by hand), already reviewed, or safe: not this queue's job.
    if (!r || r.review || r.verdict === "safe") continue;
    const looksLike = playbookFor(r.verdict, r.reasons).scenarios.filter((s) => s.id !== "no-content").map((s) => s.label).join(", ");
    const item: QueueItem = {
      key: issue.key,
      summary: clip(issue.summary, 120),
      verdict: r.verdict,
      reason: topReason(r.reasons),
      ...(looksLike ? { looksLike } : {}),
      triagedAt: r.at,
      inCampaign: !!r.campaignId,
    };
    (r.reasons.includes("too-little-content") ? needEmail : decide).push(item);
  }
  decide.sort((a, b) => SEVERITY[b.verdict] - SEVERITY[a.verdict] || a.triagedAt.localeCompare(b.triagedAt));
  needEmail.sort((a, b) => a.triagedAt.localeCompare(b.triagedAt));
  return {
    decide,
    needEmail,
    ...(opts.truncated ? { note: `Showing the oldest ${QUEUE_PAGE_SIZE} open flagged tickets; newer ones will appear as these are reviewed or closed.` } : {}),
  };
}
