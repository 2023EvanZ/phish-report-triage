// Rovo actions (also exposed as MCP tools). All read-only (actionVerb GET). The app reads
// storage as itself, so each answer is filtered by what the *asking user* can open in
// Jira, checked with asUser. Inputs are never trusted for authorization.

import api, { route } from "@forge/api";
import kvs, { WhereConditions } from "@forge/kvs";
import type { Campaign } from "./core/campaign";
import { campaignFor, recentCampaigns, reportTriage } from "./insights";
import type { AccessCheck, InsightsSource } from "./insights";
import type { TriageRecord } from "./writeback";

const MAX_KEYS_CHECKED = 200;
const CONCURRENCY = 10;

/** Keys the invoking user can browse. A failed check counts as "no access". */
export const userCanSee: AccessCheck = async (keys) => {
  const visible = new Set<string>();
  const todo = keys.slice(0, MAX_KEYS_CHECKED);
  for (let i = 0; i < todo.length; i += CONCURRENCY) {
    await Promise.all(
      todo.slice(i, i + CONCURRENCY).map(async (key) => {
        try {
          const res = await api.asUser().requestJira(route`/rest/api/3/issue/${key}?fields=none`, { headers: { Accept: "application/json" } });
          if (res.ok) visible.add(key);
        } catch {
          /* no user context or no access */
        }
      }),
    );
  }
  return visible;
};

export const forgeInsights: InsightsSource = {
  async listCampaigns() {
    const out: Campaign[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      let q = kvs.query().where("key", WhereConditions.beginsWith("campaign:")).limit(100);
      if (cursor) q = q.cursor(cursor);
      const { results, nextCursor } = await q.getMany<Campaign>();
      out.push(...results.map((r) => r.value));
      if (!nextCursor) break;
      cursor = nextCursor;
    }
    return out;
  },
  getRecord: async (k) => ((await kvs.get(`triage:${k}`)) as TriageRecord | undefined) ?? null,
  getCampaign: async (id) => ((await kvs.get(`campaign:${id}`)) as Campaign | undefined) ?? null,
};

type ActionPayload = Record<string, unknown> & { context?: { jira?: { issueKey?: string } } };

/** The issue key from the input, or from the Jira issue the user is looking at. */
const issueKeyOf = (p: ActionPayload) => (typeof p.issueKey === "string" && p.issueKey.trim() ? p.issueKey : p.context?.jira?.issueKey);

export async function listCampaignsAction(payload: ActionPayload) {
  return recentCampaigns(forgeInsights, userCanSee, { days: payload.days, now: new Date() });
}

export async function getCampaignAction(payload: ActionPayload) {
  return campaignFor(forgeInsights, userCanSee, issueKeyOf(payload));
}

export async function getReportTriageAction(payload: ActionPayload) {
  return reportTriage(forgeInsights, userCanSee, issueKeyOf(payload));
}
