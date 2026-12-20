// Backend for the agent's issue panel. The issue key comes from the Forge context of the
// issue being viewed, and every lookup is filtered by what the viewing user can open.
// Reviews are checked as the clicking user (they must be able to edit the ticket).

import api, { route } from "@forge/api";
import Resolver from "@forge/resolver";
import { analystView } from "./analyst-view";
import { reviewVerdict } from "./correction";
import { campaignFor, reportTriage } from "./insights";
import { forgeJira } from "./jira";
import { forgeInsights, userCanSee } from "./rovo";
import { effectiveConfig } from "./settings";
import { getCampaignById, getTriageRecord, saveCampaign, forgeStore } from "./store";
import { inScope } from "./writeback";

const resolver = new Resolver();

async function viewFor(key: string) {
  const triage = await reportTriage(forgeInsights, userCanSee, key);
  if (!triage.found) {
    const issue = await forgeJira.getIssue(key);
    return analystView(triage, null, { inScope: !!issue && inScope(issue, await effectiveConfig()) });
  }
  const campaign = triage.value.campaign ? await campaignFor(forgeInsights, userCanSee, key) : null;
  return analystView(triage, campaign, { inScope: true });
}

/** EDIT_ISSUES on this issue, asked as the user. Any failure counts as "no". */
async function userCanEdit(key: string): Promise<boolean> {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?issueKey=${key}&permissions=EDIT_ISSUES`, { headers: { Accept: "application/json" } });
    if (!res.ok) return false;
    const body = (await res.json()) as { permissions?: { EDIT_ISSUES?: { havePermission?: boolean } } };
    return body.permissions?.EDIT_ISSUES?.havePermission === true;
  } catch {
    return false;
  }
}

const issueKeyOf = (context: any): string | null => {
  const key: unknown = context?.extension?.issue?.key;
  return typeof key === "string" && key ? key : null;
};

resolver.define("getAnalystView", async ({ context }) => {
  const key = issueKeyOf(context);
  return key ? viewFor(key) : null;
});

resolver.define("reviewVerdict", async ({ payload, context }) => {
  const key = issueKeyOf(context);
  if (!key) return { ok: false, message: "Open this from a ticket." };
  const accountId: unknown = context?.accountId;
  const outcome = await reviewVerdict(key, (payload as { verdict?: unknown })?.verdict, typeof accountId === "string" ? accountId : undefined, {
    jira: forgeJira,
    getRecord: getTriageRecord,
    saveRecord: forgeStore.save,
    getCampaign: getCampaignById,
    saveCampaign,
    canEdit: userCanEdit,
    now: () => new Date(),
  });
  if (!outcome.ok) return { ok: false, message: outcome.message };
  if (outcome.warnings.length) console.log(JSON.stringify({ review: "done", issueKey: key, verdict: outcome.record.verdict, warnings: outcome.warnings }));
  return { ok: true, view: await viewFor(key) };
});

export const analystHandler = resolver.getDefinitions();
