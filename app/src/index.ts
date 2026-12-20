import { InvocationError, InvocationErrorCode, Queue, type AsyncEvent } from "@forge/events";
import { forgeJira } from "./jira";
import { modelEnabled } from "./model";
import type { ModelClient } from "./model";
import { forgeCampaigns, forgeStore } from "./store";
import { effectiveConfig } from "./settings";
import { processReport } from "./writeback";

const queue = new Queue({ key: "triage-queue" });

type TriageJob = {
  issueId: string;
  issueKey: string;
};

/**
 * Fires on every new issue. Kept tiny (the trigger timeout is short and undocumented):
 * it queues the work; the consumer decides whether the issue is in scope.
 */
export async function onReportCreated(event: any): Promise<void> {
  const issue = event?.issue ?? {};
  console.log(
    JSON.stringify({
      probe: "issue-created",
      key: issue.key,
      project: issue.fields?.project?.key,
      issueType: issue.fields?.issuetype?.name,
      customFieldKeys: Object.keys(event?.customFields ?? {}),
    }),
  );
  if (issue.id && issue.key) {
    const body = { issueId: issue.id, issueKey: issue.key } satisfies TriageJob;
    try {
      // One report at a time per site: campaign grouping reads then writes, and two reports of
      // the same email processed at once would otherwise start two campaigns.
      await queue.push({ body, concurrency: { key: "triage", limit: 1 } });
    } catch (e) {
      // Never lose a report over the concurrency option: fall back to a plain push.
      console.log(JSON.stringify({ probe: "push-with-concurrency-failed", error: (e as Error).message }));
      await queue.push({ body });
    }
  }
}

/**
 * Off unless TRIAGE_MODEL=on (and the manifest has the `llm` module). Loaded lazily so the
 * default, rules-only path never touches @forge/llm.
 */
async function loadModel(): Promise<ModelClient | null> {
  if (!modelEnabled(process.env)) return null;
  const { forgeModel } = await import("./forge-model");
  return forgeModel(process.env.TRIAGE_MODEL_NAME || undefined);
}

/** Most Forge redeliveries we ask for; Forge also caps retries on its side. */
const MAX_QUEUE_RETRIES = 3;

/**
 * Claims, triages and writes the verdict back. Progress is saved after every step, so a retry
 * resumes rather than repeating. Temporary failures ask the queue to redeliver later.
 */
export async function triage(event: AsyncEvent<TriageJob>): Promise<InvocationError | void> {
  const { issueKey } = event.body;
  const retryCount = event.retryContext?.retryCount ?? 0;
  const retryAfter = (seconds: number) => new InvocationError({ retryAfter: seconds, retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST });
  try {
    const model = await loadModel();
    const outcome = await processReport(issueKey, {
      jira: forgeJira, store: forgeStore, config: await effectiveConfig(), model, campaigns: forgeCampaigns, retry: retryCount > 0,
    });
    if (outcome.status === "retry") {
      console.log(JSON.stringify({ triage: "retry", issueKey, retryCount, pending: outcome.pending }));
      return retryCount < MAX_QUEUE_RETRIES ? retryAfter(outcome.retryAfterSeconds) : undefined;
    }
    console.log(
      JSON.stringify(
        outcome.status === "done"
          ? { triage: "done", issueKey, retryCount, verdict: outcome.record.verdict, score: outcome.record.score, modelUsed: outcome.record.modelUsed, modelError: outcome.record.modelError, usage: outcome.record.usage, warnings: outcome.warnings }
          : { triage: "skipped", issueKey, retryCount, reason: outcome.reason },
      ),
    );
  } catch (e) {
    // Reading the issue or storage failed before anything was decided: try again later.
    console.log(JSON.stringify({ triage: "error", issueKey, retryCount, error: (e as Error).message }));
    if (retryCount < MAX_QUEUE_RETRIES) return retryAfter(60);
  }
}

export { portalHandler } from "./resolvers";
export { adminHandler } from "./admin-resolver";
export { analystHandler } from "./analyst-resolver";
export { queueHandler } from "./queue-resolver";
export { listCampaignsAction, getCampaignAction, getReportTriageAction, checkEmailAction } from "./rovo";
