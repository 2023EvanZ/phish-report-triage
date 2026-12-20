// TriageStore on Forge KVS. The claim uses FAIL_IF_EXISTS, so two deliveries of the same
// event can't both start an issue; the claim then holds the report's progress, so a retry
// resumes where the last attempt stopped.

import { createHash } from "node:crypto";
import kvs from "@forge/kvs";
import { joinCampaign } from "./core/campaign";
import type { Campaign, CampaignKv } from "./core/campaign";
import { decideBegin, freshProgress } from "./writeback";
import type { CampaignStore, TriageRecord, TriageStore } from "./writeback";

const claimKey = (k: string) => `claim:${k}`;
const recordKey = (k: string) => `triage:${k}`;

/** The exact code for a FAIL_IF_EXISTS conflict isn't documented: accept 409 or an "exists"/"conflict" code. */
export function isKeyExists(e: unknown): boolean {
  const err = e as { code?: string; message?: string; responseDetails?: { status?: number } };
  return err?.responseDetails?.status === 409 || /exist|conflict/i.test(err?.code ?? "") || /already exists/i.test(err?.message ?? "");
}

const CLAIM_TTL = { ttl: { value: 30, unit: "DAYS" } } as const;

export const forgeStore: TriageStore = {
  async begin(issueKey, now, { retry }) {
    const fresh = freshProgress(now);
    try {
      await kvs.set(claimKey(issueKey), fresh, { keyPolicy: "FAIL_IF_EXISTS", ...CLAIM_TTL });
      return { kind: "new", progress: fresh };
    } catch (e) {
      if (!isKeyExists(e)) throw e; // any other storage failure: let the queue retry
    }
    // Events for one site run one at a time (the queue's concurrency key), so this read and
    // the write below can't interleave with another attempt.
    const decision = decideBegin(await kvs.get(claimKey(issueKey)), now, retry);
    if (decision.kind === "resume") await kvs.set(claimKey(issueKey), decision.progress, CLAIM_TTL);
    return decision;
  },
  async checkpoint(issueKey, progress) {
    await kvs.set(claimKey(issueKey), progress, CLAIM_TTL);
  },
  async release(issueKey) {
    await kvs.delete(claimKey(issueKey));
  },
  async save(record: TriageRecord) {
    // Kept 30 days, like campaigns and claims (the privacy policy promises it).
    await kvs.set(recordKey(record.issueKey), record, CLAIM_TTL);
  },
};

/** A campaign stays open 30 days after its latest report; every write renews it. */
const CAMPAIGN_TTL = { value: 30, unit: "DAYS" } as const;

const campaignKv: CampaignKv = {
  get: async <T>(key: string) => (await kvs.get(key)) as T | undefined,
  set: async (key, value) => {
    await kvs.set(key, value as never, { ttl: CAMPAIGN_TTL });
  },
};

/** KVS keys allow a limited character set, so campaign keys (addresses, URLs) are hashed. */
const hashKey = (k: string) => createHash("sha256").update(k).digest("hex").slice(0, 32);

export const forgeCampaigns: CampaignStore = {
  join: (issueKey, keys, now, verdict) => joinCampaign(campaignKv, hashKey, issueKey, keys, now, verdict),
};

export const getTriageRecord = async (issueKey: string) => ((await kvs.get(recordKey(issueKey))) as TriageRecord | undefined) ?? null;
export const getCampaignById = async (id: string) => ((await kvs.get(`campaign:${id}`)) as Campaign | undefined) ?? null;
/** Renews the campaign's 30 days, like every other campaign write. */
export const saveCampaign = (c: Campaign) => campaignKv.set(`campaign:${c.id}`, c);

/** For the portal panel: a report's stored verdict and its campaign. */
export async function readTriage(issueKey: string): Promise<{ record: TriageRecord | null; campaign: Campaign | null }> {
  const record = ((await kvs.get(recordKey(issueKey))) as TriageRecord | undefined) ?? null;
  const campaign = record?.campaignId ? (((await kvs.get(`campaign:${record.campaignId}`)) as Campaign | undefined) ?? null) : null;
  return { record, campaign };
}
