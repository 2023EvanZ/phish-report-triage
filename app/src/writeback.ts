// One report, end to end: claim it (so a retried or duplicated event can't comment twice),
// read it, run the rules, write the verdict back. Dependencies are injected, so the whole
// flow is unit-tested with fakes; index.ts wires in Forge's Jira API, KVS and (only when
// switched on) the model.

import { adfToText } from "./adf";
import { campaignKeys } from "./core/campaign";
import type { Campaign } from "./core/campaign";
import { combine, redactReport, triageWithRules } from "./core/index";
import type { EscalationDecision, TriageResult, Verdict } from "./core/index";
import type { IssueSnapshot, JiraClient } from "./jira";
import { askModel } from "./model";
import type { ModelClient, ModelUsage } from "./model";
import { ALL_LABELS, PRIORITY_FOR, shouldSetPriority, buildCampaignNote, buildComment, buildReporterReply, labelFor } from "./present";

export interface TriageRecord {
  issueKey: string;
  verdict: TriageResult["verdict"];
  confidence: number;
  score: number;
  reasons: string[];
  escalated: boolean;
  /** The model answered and its answer went into the verdict. */
  modelUsed: boolean;
  /** Why the model's answer couldn't be used, when it was asked. */
  modelError?: string;
  usage?: ModelUsage;
  /** The campaign's id (its first ticket), when the report was grouped. */
  campaignId?: string;
  at: string;
  /** Set once an agent confirmed or changed the verdict from the issue panel. */
  review?: { automaticVerdict: Verdict; at: string };
}

/** The write-back steps, in order. Each is done at most once per report, even across retries. */
export type Step = "comment" | "labels" | "priority" | "reply" | "link" | "note" | "resolve";

/**
 * A report's progress, stored under its claim. It makes processing resumable: a retry (or a
 * duplicate event after a crashed attempt) picks up where the last attempt stopped instead of
 * either redoing everything (a second comment) or nothing (a report stuck on "Checking").
 */
export interface Progress {
  status: "working" | "done";
  /** When the current attempt took the claim; an attempt older than the lease is presumed dead. */
  startedAt: string;
  attempts: number;
  /** The verdict, fixed on the first attempt so a retry can't change its mind (the model isn't deterministic). */
  result?: {
    verdict: Verdict;
    confidence: number;
    reasons: string[];
    escalation: EscalationDecision;
    modelUsed: boolean;
    modelUnavailable: boolean;
    modelError?: string;
    usage?: ModelUsage;
  };
  /** undefined: not joined yet; null: no campaign. */
  campaign?: { id: string; primaryKey: string; size: number } | null;
  done: Step[];
  warnings: string[];
}

export type Begin = { kind: "new" | "resume"; progress: Progress } | { kind: "skip"; reason: "already-done" | "in-progress" };

/** An attempt that hasn't finished within this long is presumed dead (the function timeout is 120 s). */
export const LEASE_MS = 5 * 60_000;
/** Attempts per report before the remaining steps are given up as warnings. */
export const MAX_ATTEMPTS = 4;

export const freshProgress = (now: Date): Progress => ({ status: "working", startedAt: now.toISOString(), attempts: 1, done: [], warnings: [] });

/**
 * Whether this attempt may work on a report that already has a claim. Claims written before
 * progress tracking existed ({ at }) count as done. A queue retry of the same event takes over
 * at once (the earlier attempt has ended); a duplicate event only once the lease has run out.
 */
export function decideBegin(current: unknown, now: Date, retry: boolean): Begin {
  const cur = current as Partial<Progress> | undefined;
  if (!cur || cur.status === undefined || cur.status === "done") return { kind: "skip", reason: "already-done" };
  const age = now.getTime() - Date.parse(cur.startedAt ?? "");
  if (!retry && Number.isFinite(age) && age < LEASE_MS) return { kind: "skip", reason: "in-progress" };
  return { kind: "resume", progress: { ...(cur as Progress), startedAt: now.toISOString(), attempts: (cur.attempts ?? 1) + 1 } };
}

export interface TriageStore {
  /** Claims the report, or resumes it (see decideBegin). */
  begin(issueKey: string, now: Date, opts: { retry: boolean }): Promise<Begin>;
  checkpoint(issueKey: string, progress: Progress): Promise<void>;
  /** Drop the claim entirely, so a later event starts fresh. */
  release(issueKey: string): Promise<void>;
  save(record: TriageRecord): Promise<void>;
}

/** Jira rate limits, server errors and anything that isn't a Jira HTTP error (network, storage) are worth retrying. */
export function isTransient(e: unknown): boolean {
  const status = (e as { status?: unknown })?.status;
  return typeof status === "number" ? status === 429 || status >= 500 : true;
}

export interface TriageConfig {
  orgDomains: string[];
  /** Only these project keys. Empty = every Jira Service Management project. */
  projectKeys: string[];
  /** Post a plain-language public reply for the reporter. Default on. */
  reporterReply?: boolean;
  /** Move duplicate reports to a done status after linking them. Default off. */
  autoResolveDuplicates?: boolean;
}

export interface CampaignStore {
  /** Adds the report to a matching campaign or starts one; null when there's nothing to match on. */
  join(issueKey: string, keys: string[], now: Date, verdict?: Verdict): Promise<Campaign | null>;
}

export type ProcessOutcome =
  | { status: "done"; record: TriageRecord; warnings: string[] }
  | { status: "retry"; retryAfterSeconds: number; pending: string[] }
  | { status: "skipped"; reason: "already-done" | "in-progress" | "not-found" | "out-of-scope" };

/**
 * Which requests are phishing reports when TRIAGE_PROJECTS isn't set: a service project
 * request whose request type (or, without one, issue type) is named like one. Anything
 * else (a laptop request in the same help desk) is left alone.
 */
export const REPORT_TYPE_RE = /phish|suspicious\s+(e-?mail|message|link)|report\s+(an?\s+)?(e-?mail|spam)|\bspam\b/i;

export function isReportRequest(issue: IssueSnapshot): boolean {
  if (issue.projectTypeKey !== "service_desk") return false;
  const name = issue.requestTypeName ?? issue.issueTypeName ?? "";
  return REPORT_TYPE_RE.test(name);
}

/** Whether this app handles the issue: the configured projects, else phishing-report requests. */
export function inScope(issue: IssueSnapshot, config: Pick<TriageConfig, "projectKeys">): boolean {
  return config.projectKeys.length ? config.projectKeys.includes(issue.projectKey.toUpperCase()) : isReportRequest(issue);
}

export function readConfig(env: Record<string, string | undefined>): TriageConfig {
  const list = (v: string | undefined) => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const flag = (v: string | undefined) => (v ?? "").trim().toLowerCase();
  return {
    orgDomains: list(env.ORG_DOMAINS).map((d) => d.toLowerCase()),
    projectKeys: list(env.TRIAGE_PROJECTS).map((k) => k.toUpperCase()),
    reporterReply: flag(env.REPORTER_REPLY) !== "off",
    autoResolveDuplicates: flag(env.AUTO_RESOLVE_DUPLICATES) === "on",
  };
}

export async function processReport(
  issueKey: string,
  deps: {
    jira: JiraClient;
    store: TriageStore;
    config: TriageConfig;
    /** Absent or null = model switched off: rules only, nothing leaves Atlassian. */
    model?: ModelClient | null;
    /** Absent = no campaign grouping. */
    campaigns?: CampaignStore;
    now?: () => Date;
    /** True when the queue is redelivering this event after a failed attempt. */
    retry?: boolean;
  },
): Promise<ProcessOutcome> {
  const { jira, store, config } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const begun = await store.begin(issueKey, now, { retry: deps.retry ?? false });
  if (begun.kind === "skip") return { status: "skipped", reason: begun.reason };
  const p = begun.progress;
  const save = () => store.checkpoint(issueKey, p);
  const retryLater = (pending: string[]): ProcessOutcome => ({ status: "retry", retryAfterSeconds: 30 * p.attempts, pending });
  const canRetry = p.attempts < MAX_ATTEMPTS;

  // Reading the issue: nothing has been written yet, so a failure is simply retried.
  const issue = await jira.getIssue(issueKey);
  if (!issue) {
    await store.release(issueKey);
    return { status: "skipped", reason: "not-found" };
  }
  if (!inScope(issue, config)) {
    p.status = "done"; // never revisit
    await save();
    return { status: "skipped", reason: "out-of-scope" };
  }

  // Rules are deterministic, so the evidence is recomputed on every attempt; the verdict is not.
  const { features, rules, escalation } = triageWithRules(
    { summary: issue.summary, text: adfToText(issue.description) },
    { orgDomains: config.orgDomains },
  );
  if (!p.result) {
    // Grey zone only, and only a redacted copy. A failed or unparseable answer falls back
    // to the rules rather than failing the report.
    const answer = escalation.escalate && deps.model ? await askModel(redactReport(features), deps.model) : null;
    const modelResult = answer?.ok ? answer.result : null;
    const combined = combine(features, rules, modelResult);
    p.result = {
      verdict: combined.verdict,
      confidence: combined.confidence,
      reasons: combined.reasons,
      escalation,
      modelUsed: modelResult !== null,
      modelUnavailable: answer !== null && !answer.ok,
      ...(answer && !answer.ok ? { modelError: answer.error } : {}),
      ...(answer?.usage ? { usage: answer.usage } : {}),
    };
    await save();
  }
  const r = p.result;
  const result: TriageResult = { verdict: r.verdict, confidence: r.confidence, reasons: r.reasons, source: r.modelUsed ? "model" : "rules" };

  // Group flagged reports only: merging benign mail would hide real campaigns. Joining is
  // idempotent per issue, and nothing is on the ticket yet, so a storage hiccup is retried;
  // after the last attempt grouping is skipped rather than holding up the verdict.
  if (p.campaign === undefined) {
    if (result.verdict !== "safe" && deps.campaigns) {
      try {
        const c = await deps.campaigns.join(issueKey, campaignKeys(features), now, result.verdict);
        p.campaign = c ? { id: c.id, primaryKey: c.primaryKey, size: c.members.length } : null;
      } catch (e) {
        if (canRetry) {
          await save();
          return retryLater([`campaign: ${(e as Error).message}`]);
        }
        p.warnings.push(`campaign: ${(e as Error).message}`);
        p.campaign = null;
      }
    } else {
      p.campaign = null;
    }
    await save();
  }
  const campaign = p.campaign;
  const duplicateOf = campaign && campaign.primaryKey !== issueKey ? campaign.primaryKey : null;

  // Each step runs once. A temporary failure (rate limit, 5xx, network) leaves it for the next
  // attempt; a permanent one (no permission, no such priority) becomes a warning. Progress is
  // saved after every step, so a crash repeats at most the step it died in.
  const pending: string[] = [];
  const step = async (name: Step, run: () => Promise<void>) => {
    if (p.done.includes(name)) return;
    try {
      await run();
      p.done.push(name);
    } catch (e) {
      const msg = `${name}: ${(e as Error).message}`;
      if (isTransient(e) && canRetry) pending.push(msg);
      else {
        p.warnings.push(msg);
        p.done.push(name);
      }
    }
    await save();
  };

  await step("comment", async () => {
    // A resumed attempt may have died between posting and saving progress: don't post twice.
    if (begun.kind === "resume" && jira.hasTriageComment && (await jira.hasTriageComment(issueKey))) return;
    await jira.addInternalComment(
      issueKey,
      buildComment(result, features, { escalation: r.escalation, modelUsed: r.modelUsed, modelUnavailable: r.modelUnavailable, ...(campaign ? { campaign: { primaryKey: campaign.primaryKey, size: campaign.size } } : {}) }, issueKey),
    );
  });
  // Labels and priority are useful but not essential: a missing priority scheme or a
  // permission gap shouldn't hide the verdict.
  await step("labels", () => jira.updateLabels(issueKey, [labelFor(result.verdict)], ALL_LABELS.filter((l) => l !== labelFor(result.verdict) && issue.labels.includes(l))));
  const priority = PRIORITY_FOR[result.verdict];
  if (priority && shouldSetPriority(issue.priorityName, priority)) await step("priority", () => jira.setPriority(issueKey, priority));
  if (config.reporterReply !== false) {
    await step("reply", async () => {
      // Same as the verdict comment: a crash after posting mustn't send the reporter a second reply.
      if (begun.kind === "resume" && jira.hasReporterReply && (await jira.hasReporterReply(issueKey))) return;
      await jira.addPublicComment(issueKey, buildReporterReply(result.verdict, { duplicate: duplicateOf !== null, needsContent: features.reasons.includes("too-little-content") }));
    });
  }
  if (campaign && duplicateOf) {
    await step("link", () => jira.linkDuplicate(issueKey, duplicateOf));
    // Closing a duplicate nothing points to would lose the report, so the link comes first: if it
    // will be retried, so will these; if it failed for good, the ticket stays open.
    if (!p.done.includes("link")) return retryLater(pending);
    const linked = !p.warnings.some((w) => w.startsWith("link: "));
    await step("note", () => jira.addInternalComment(duplicateOf, buildCampaignNote(issueKey, campaign.size, { primaryKey: duplicateOf, linked })));
    if (config.autoResolveDuplicates && linked) {
      await step("resolve", async () => {
        if (!(await jira.resolve(issueKey))) p.warnings.push("resolve: no done transition without a screen");
      });
    }
  }
  if (pending.length) return retryLater(pending);

  const record: TriageRecord = {
    issueKey,
    verdict: result.verdict,
    confidence: result.confidence,
    score: features.score,
    reasons: features.reasons,
    escalated: r.escalation.escalate,
    modelUsed: r.modelUsed,
    ...(r.modelError ? { modelError: r.modelError } : {}),
    ...(r.usage ? { usage: r.usage } : {}),
    ...(campaign ? { campaignId: campaign.id } : {}),
    at: now.toISOString(),
  };
  try {
    await store.save(record);
  } catch (e) {
    if (canRetry) return retryLater([`record: ${(e as Error).message}`]);
    throw e;
  }
  p.status = "done";
  try {
    await save();
  } catch (e) {
    // The record is saved; a stale "working" claim only means a later duplicate may redo nothing harmful.
    p.warnings.push(`progress: ${(e as Error).message}`);
  }
  return { status: "done", record, warnings: p.warnings };
}
