import { Queue, type AsyncEvent } from "@forge/events";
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
    await queue.push({ body: { issueId: issue.id, issueKey: issue.key } satisfies TriageJob });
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

/** Claims, triages and writes the verdict back. Throwing lets the queue retry. */
export async function triage(event: AsyncEvent<TriageJob>): Promise<void> {
  const { issueKey } = event.body;
  const model = await loadModel();
  const outcome = await processReport(issueKey, { jira: forgeJira, store: forgeStore, config: await effectiveConfig(), model, campaigns: forgeCampaigns });
  console.log(
    JSON.stringify(
      outcome.status === "done"
        ? { triage: "done", issueKey, verdict: outcome.record?.verdict, score: outcome.record?.score, modelUsed: outcome.record?.modelUsed, modelError: outcome.record?.modelError, usage: outcome.record?.usage, warnings: outcome.warnings }
        : { triage: "skipped", issueKey, reason: outcome.reason },
    ),
  );
}

export { portalHandler } from "./resolvers";
export { adminHandler } from "./admin-resolver";
export { analystHandler } from "./analyst-resolver";
export { listCampaignsAction, getCampaignAction, getReportTriageAction, checkEmailAction } from "./rovo";
