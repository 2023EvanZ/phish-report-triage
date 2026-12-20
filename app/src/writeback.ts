// One report, end to end: claim it (so a retried or duplicated event can't comment twice),
// read it, run the rules, write the verdict back. Dependencies are injected, so the whole
// flow is unit-tested with fakes; index.ts wires in Forge's Jira API, KVS and (only when
// switched on) the model.

import { adfToText } from "./adf";
import { campaignKeys } from "./core/campaign";
import type { Campaign } from "./core/campaign";
import { combine, redactReport, triageWithRules } from "./core/index";
import type { TriageResult, Verdict } from "./core/index";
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

export interface TriageStore {
  /** True if this call claimed the issue; false if it was already claimed or done. */
  claim(issueKey: string): Promise<boolean>;
  /** Give the claim back after a failure, so a retry can process the issue. */
  release(issueKey: string): Promise<void>;
  save(record: TriageRecord): Promise<void>;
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
  | { status: "done"; record: TriageRecord | null; warnings: string[] }
  | { status: "skipped"; reason: "already-claimed" | "not-found" | "out-of-scope" };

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
  },
): Promise<ProcessOutcome> {
  const { jira, store, config } = deps;
  const now = (deps.now ?? (() => new Date()))();
  const warnings: string[] = [];
  if (!(await store.claim(issueKey))) return { status: "skipped", reason: "already-claimed" };
  let commented = false;
  try {
    const issue = await jira.getIssue(issueKey);
    if (!issue) {
      await store.release(issueKey);
      return { status: "skipped", reason: "not-found" };
    }
    if (!inScope(issue, config)) return { status: "skipped", reason: "out-of-scope" }; // keep the claim: never revisit

    const { features, rules, escalation } = triageWithRules(
      { summary: issue.summary, text: adfToText(issue.description) },
      { orgDomains: config.orgDomains },
    );
    // Grey zone only, and only a redacted copy. A failed or unparseable answer falls back
    // to the rules rather than failing the report.
    const answer = escalation.escalate && deps.model ? await askModel(redactReport(features), deps.model) : null;
    const modelResult = answer?.ok ? answer.result : null;
    const result = combine(features, rules, modelResult);
    const modelUsed = modelResult !== null;
    const modelUnavailable = answer !== null && !answer.ok;

    // Group flagged reports only: merging benign mail would hide real campaigns. Grouping is
    // a convenience, so a storage failure here doesn't stop the verdict.
    let campaign: Campaign | null = null;
    if (result.verdict !== "safe" && deps.campaigns) {
      try {
        campaign = await deps.campaigns.join(issueKey, campaignKeys(features), now, result.verdict);
      } catch (e) {
        warnings.push(`campaign: ${(e as Error).message}`);
      }
    }
    const duplicateOf = campaign && campaign.primaryKey !== issueKey ? campaign.primaryKey : null;

    await jira.addInternalComment(
      issueKey,
      buildComment(result, features, { escalation, modelUsed, modelUnavailable, ...(campaign ? { campaign: { primaryKey: campaign.primaryKey, size: campaign.members.length } } : {}) }, issueKey),
    );
    commented = true;

    // Labels and priority are useful but not essential: a missing priority scheme or a
    // permission gap shouldn't hide the verdict, which is already on the ticket.
    try {
      await jira.updateLabels(issueKey, [labelFor(result.verdict)], ALL_LABELS.filter((l) => l !== labelFor(result.verdict) && issue.labels.includes(l)));
    } catch (e) {
      warnings.push(`labels: ${(e as Error).message}`);
    }
    const priority = PRIORITY_FOR[result.verdict];
    if (priority && shouldSetPriority(issue.priorityName, priority)) {
      try {
        await jira.setPriority(issueKey, priority);
      } catch (e) {
        warnings.push(`priority: ${(e as Error).message}`);
      }
    }

    if (config.reporterReply !== false) {
      try {
        await jira.addPublicComment(issueKey, buildReporterReply(result.verdict, { duplicate: duplicateOf !== null, needsContent: features.reasons.includes("too-little-content") }));
      } catch (e) {
        warnings.push(`reporter reply: ${(e as Error).message}`);
      }
    }

    if (campaign && duplicateOf) {
      try {
        await jira.linkDuplicate(issueKey, duplicateOf);
      } catch (e) {
        warnings.push(`link: ${(e as Error).message}`);
      }
      try {
        await jira.addInternalComment(duplicateOf, buildCampaignNote(issueKey, campaign.members.length));
      } catch (e) {
        warnings.push(`campaign note: ${(e as Error).message}`);
      }
      if (config.autoResolveDuplicates) {
        try {
          if (!(await jira.resolve(issueKey))) warnings.push("resolve: no done transition without a screen");
        } catch (e) {
          warnings.push(`resolve: ${(e as Error).message}`);
        }
      }
    }

    const record: TriageRecord = {
      issueKey,
      verdict: result.verdict,
      confidence: result.confidence,
      score: features.score,
      reasons: features.reasons,
      escalated: escalation.escalate,
      modelUsed,
      ...(answer && !answer.ok ? { modelError: answer.error } : {}),
      ...(answer?.usage ? { usage: answer.usage } : {}),
      ...(campaign ? { campaignId: campaign.id } : {}),
      at: now.toISOString(),
    };
    await store.save(record);
    return { status: "done", record, warnings };
  } catch (e) {
    // Before the comment nothing reached the ticket, so release and let the queue retry.
    // After it, keep the claim: a retry would post a second comment.
    if (!commented) {
      await store.release(issueKey);
      throw e;
    }
    return { status: "done", record: null, warnings: [...warnings, `after comment: ${(e as Error).message}`] };
  }
}
