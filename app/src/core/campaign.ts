// Campaign grouping: when several employees report the same phishing email, the help desk
// should work one ticket, not ten. A report's "campaign keys" are the things a campaign
// reuses across recipients: the sending address, a non-org sender domain, the suspicious
// link targets, and a distinctive subject. Two reports sharing any key join one campaign.
// Only reports the rules or model flag are grouped; benign mail is never merged.

import type { ReportFeatures } from "./features";
import type { Verdict } from "./types";
import { registrableDomain } from "./vendor/domains";

/** Subjects shorter than this (after normalizing) are too generic to group on ("Invoice"). */
export const MIN_SUBJECT_CHARS = 24;

export function normalizeSubject(subject: string): string {
  return subject
    .toLowerCase()
    .replace(/^\s*((re|fw|fwd|aw|wg)\s*:\s*)+/i, "")
    .replace(/[^\p{L}0-9]+/gu, " ")
    .replace(/[0-9]+/g, "#")
    .trim()
    .slice(0, 120)
    .trim();
}

export function campaignKeys(f: ReportFeatures): string[] {
  const keys = new Set<string>();
  if (f.from && !f.internalSender) {
    keys.add(`from:${f.from.address}`);
    // A free-mail domain is shared by millions of senders; only the address identifies them.
    if (!f.freeMailSender) keys.add(`domain:${registrableDomain(f.from.domain)}`);
  }
  for (const l of f.links) {
    if (l.internal || !l.host) continue;
    const suspicious = l.textMismatch || l.shortener || l.urlScore >= 1;
    if (!suspicious) continue; // a footer link to a big real site would merge unrelated campaigns
    if (l.shortener) {
      // Every short link shares the shortener's domain; the path is what identifies it.
      try {
        const u = new URL(l.href);
        keys.add(`url:${u.host}${u.pathname}`.slice(0, 200));
      } catch {
        /* unparseable: skip */
      }
    } else {
      keys.add(`site:${l.registrableDomain || l.host}`);
    }
  }
  // Never the reporter's own summary: two people typing "Is this email phishing or real?" about
  // different emails would be linked as duplicates.
  const subject = f.subjectFromEmail ? normalizeSubject(f.subject) : "";
  if (subject.length >= MIN_SUBJECT_CHARS) keys.add(`subject:${subject}`);
  return [...keys];
}

export interface Campaign {
  id: string;
  /** The first report; later ones are linked to it. */
  primaryKey: string;
  members: string[];
  keys: string[];
  firstSeen: string;
  lastSeen: string;
  /** The most severe verdict among its reports. */
  verdict?: Verdict;
}

const SEVERITY: Record<Verdict, number> = { safe: 0, suspicious: 1, phishing: 2 };
const worst = (a: Verdict | undefined, b: Verdict | undefined): Verdict | undefined =>
  !a ? b : !b ? a : SEVERITY[b] > SEVERITY[a] ? b : a;

/** The little bit of key-value storage campaign grouping needs (Forge KVS in production). */
export interface CampaignKv {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export type KeyHasher = (key: string) => string;

/**
 * Adds a report to the campaign it matches, or starts a new one. Idempotent per issue, so a
 * queue retry doesn't double-count. Not transactional: two matching reports processed at
 * the same instant can start two campaigns; the next report joins the older one.
 */
export async function joinCampaign(
  kv: CampaignKv,
  hash: KeyHasher,
  issueKey: string,
  keys: string[],
  now: Date,
  verdict?: Verdict,
): Promise<Campaign | null> {
  if (!keys.length) return null;
  const indexKey = (k: string) => `ckey:${hash(k)}`;
  const at = now.toISOString();

  let campaign: Campaign | undefined;
  const indexed = new Set<string>(); // keys already pointing at a live campaign
  for (const k of keys) {
    const id = await kv.get<string>(indexKey(k));
    if (!id) continue;
    const found = await kv.get<Campaign>(`campaign:${id}`);
    if (!found) continue; // campaign expired: the key is free again
    indexed.add(k);
    if (!campaign || found.firstSeen < campaign.firstSeen) campaign = found;
  }

  const next: Campaign = campaign
    ? {
        ...campaign,
        members: campaign.members.includes(issueKey) ? campaign.members : [...campaign.members, issueKey],
        keys: [...new Set([...campaign.keys, ...keys])],
        lastSeen: at,
        ...(worst(campaign.verdict, verdict) ? { verdict: worst(campaign.verdict, verdict) } : {}),
      }
    : { id: issueKey, primaryKey: issueKey, members: [issueKey], keys, firstSeen: at, lastSeen: at, ...(verdict ? { verdict } : {}) };

  await kv.set(`campaign:${next.id}`, next);
  // Point new keys at this campaign; keys owned by another live campaign stay with it.
  for (const k of keys) if (!indexed.has(k)) await kv.set(indexKey(k), next.id);
  return next;
}
