// Analyst review: an agent confirms the automatic verdict or changes it from the issue
// panel. The ticket's labels and priority follow (priority is still only ever raised), an
// internal comment records who did it and what the check had said, the reporter's portal
// panel switches to "the help desk checked", and the campaign's verdict is recomputed from
// its reports. Who reviewed lives in the Jira comment (Jira's own audit trail), not in app
// storage, which keeps no account IDs. Dependencies are injected, so this is unit-tested.

import type { Campaign } from "./core/campaign";
import type { Verdict } from "./core/index";
import type { JiraClient } from "./jira";
import { ALL_LABELS, PRIORITY_FOR, labelFor, shouldSetPriority } from "./present";
import type { TriageRecord } from "./writeback";

export const VERDICTS: readonly Verdict[] = ["phishing", "suspicious", "safe"];
export const isVerdict = (v: unknown): v is Verdict => typeof v === "string" && (VERDICTS as readonly string[]).includes(v);

/** Campaign members read when recomputing its verdict; bigger campaigns keep the worse verdict. */
export const MAX_MEMBERS_RECOMPUTED = 50;

export interface ReviewDeps {
  jira: JiraClient;
  getRecord(issueKey: string): Promise<TriageRecord | null>;
  saveRecord(record: TriageRecord): Promise<void>;
  getCampaign(id: string): Promise<Campaign | null>;
  saveCampaign(campaign: Campaign): Promise<void>;
  /** Whether the person clicking may edit this issue (checked as them, not as the app). */
  canEdit(issueKey: string): Promise<boolean>;
  now(): Date;
}

export type ReviewOutcome = { ok: true; record: TriageRecord; warnings: string[] } | { ok: false; message: string };

const SEVERITY: Record<Verdict, number> = { safe: 0, suspicious: 1, phishing: 2 };
const NAME: Record<Verdict, string> = { phishing: "phishing", suspicious: "suspicious (needs more checking)", safe: "safe" };

type Node = Record<string, unknown>;
const text = (t: string, strong = false): Node => (strong ? { type: "text", text: t, marks: [{ type: "strong" }] } : { type: "text", text: t });

export function buildReviewComment(verdict: Verdict, automatic: Verdict, previous: Verdict, accountId: string | undefined): Node {
  const who: Node[] = accountId ? [{ type: "mention", attrs: { id: accountId } }] : [text("an agent")];
  const what =
    verdict === previous
      ? [text("verdict confirmed as "), text(NAME[verdict], true), text(" by ")]
      : [text("verdict changed from "), text(NAME[previous]), text(" to "), text(NAME[verdict], true), text(" by ")];
  const tail = verdict === automatic ? "" : ` The automatic check had rated it ${automatic}.`;
  return {
    type: "doc",
    version: 1,
    content: [{ type: "paragraph", content: [text("Phish Report Triage: ", true), ...what, ...who, text(`.${tail} The reporter's portal panel now says the help desk checked it.`)] }],
  };
}

export async function reviewVerdict(issueKey: string, verdict: unknown, accountId: string | undefined, deps: ReviewDeps): Promise<ReviewOutcome> {
  if (!isVerdict(verdict)) return { ok: false, message: "Pick phishing, suspicious or safe." };
  if (!(await deps.canEdit(issueKey))) return { ok: false, message: "You need permission to edit this ticket to review its verdict." };
  const record = await deps.getRecord(issueKey);
  if (!record) return { ok: false, message: "This report hasn't been checked yet. Try again in a minute." };
  const issue = await deps.jira.getIssue(issueKey);
  if (!issue) return { ok: false, message: "The ticket couldn't be read." };

  const previous = record.verdict;
  const automatic = record.review?.automaticVerdict ?? record.verdict;
  if (record.review && previous === verdict) return { ok: false, message: `Already reviewed as ${verdict}.` };
  const warnings: string[] = [];

  // The comment first: if it fails nothing changed, and the audit trail never misses a change.
  await deps.jira.addInternalComment(issueKey, buildReviewComment(verdict, automatic, previous, accountId));

  try {
    const remove = ALL_LABELS.filter((l) => l !== labelFor(verdict) && issue.labels.includes(l));
    if (remove.length || !issue.labels.includes(labelFor(verdict))) await deps.jira.updateLabels(issueKey, [labelFor(verdict)], remove);
  } catch (e) {
    warnings.push(`labels: ${(e as Error).message}`);
  }
  const priority = PRIORITY_FOR[verdict];
  if (priority && shouldSetPriority(issue.priorityName, priority)) {
    try {
      await deps.jira.setPriority(issueKey, priority);
    } catch (e) {
      warnings.push(`priority: ${(e as Error).message}`);
    }
  }

  const next: TriageRecord = { ...record, verdict, review: { automaticVerdict: automatic, at: deps.now().toISOString() } };
  await deps.saveRecord(next);

  if (record.campaignId && previous !== verdict) {
    try {
      await recomputeCampaign(record.campaignId, issueKey, next, deps);
    } catch (e) {
      warnings.push(`campaign: ${(e as Error).message}`);
    }
  }
  return { ok: true, record: next, warnings };
}

/** The campaign's verdict becomes the worst verdict among its reports, now that one changed. */
async function recomputeCampaign(id: string, changedKey: string, changed: TriageRecord, deps: ReviewDeps): Promise<void> {
  const campaign = await deps.getCampaign(id);
  if (!campaign) return;
  let worst: Verdict | undefined;
  if (campaign.members.length > MAX_MEMBERS_RECOMPUTED) {
    // Too many to read: a raise is safe to apply, a lowering isn't.
    worst = !campaign.verdict || SEVERITY[changed.verdict] > SEVERITY[campaign.verdict] ? changed.verdict : campaign.verdict;
  } else {
    for (const m of campaign.members) {
      const v = m === changedKey ? changed.verdict : (await deps.getRecord(m))?.verdict;
      if (v && (!worst || SEVERITY[v] > SEVERITY[worst])) worst = v;
    }
  }
  if (worst && worst !== campaign.verdict) await deps.saveCampaign({ ...campaign, verdict: worst });
}
