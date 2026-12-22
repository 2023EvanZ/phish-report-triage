// What the Rovo agent and the MCP tools can tell an analyst: recent campaigns, one
// campaign, one report's triage. Pure, with storage and Jira permissions injected, so it
// is tested without Forge. Every answer is filtered to tickets the asking user can open
// in Jira (the app itself can read everything, so it must not answer for them blindly).
// Indicators are defanged: these answers get pasted into chats and other tools.

import type { Campaign } from "./core/campaign";
import { REASON_TEXT } from "./core/index";
import type { ReportReason, Verdict } from "./core/index";
import { playbookFor } from "./playbooks";
import { defang } from "./present";
import type { TriageRecord } from "./writeback";

/** Returns the subset of issue keys the asking user may browse. */
export type AccessCheck = (issueKeys: string[]) => Promise<Set<string>>;

export interface InsightsSource {
  /** `truncated` when storage held more campaigns than one listing reads. */
  listCampaigns(): Promise<{ campaigns: Campaign[]; truncated: boolean }>;
  getRecord(issueKey: string): Promise<TriageRecord | null>;
  getCampaign(id: string): Promise<Campaign | null>;
}

export interface Indicators {
  senders: string[];
  senderDomains: string[];
  linkSites: string[];
  shortLinks: string[];
  subjects: string[];
}

const defangHost = (d: string) => d.replace(/\./g, "[.]");
const defangAddress = (a: string) => {
  const at = a.lastIndexOf("@");
  return at === -1 ? defangHost(a) : `${a.slice(0, at)}@${defangHost(a.slice(at + 1))}`;
};

export function indicators(keys: string[]): Indicators {
  const out: Indicators = { senders: [], senderDomains: [], linkSites: [], shortLinks: [], subjects: [] };
  for (const k of keys) {
    const i = k.indexOf(":");
    const kind = k.slice(0, i);
    const v = k.slice(i + 1);
    if (kind === "from") out.senders.push(defangAddress(v));
    else if (kind === "domain") out.senderDomains.push(defangHost(v));
    else if (kind === "site") {
      // Campaigns saved before header autolinks were ignored can hold "mailfrom=evil.example".
      if (!v.includes("=")) out.linkSites.push(defangHost(v));
    }
    else if (kind === "url") out.shortLinks.push(defang(`https://${v}`));
    else if (kind === "subject") out.subjects.push(v);
  }
  return out;
}

export interface CampaignSummary {
  /** The ticket to work it on: the first report, or the earliest one the user can open. */
  ticket: string;
  verdict: Verdict | "unknown";
  /** Reports the asking user can see (all of them when `complete`). */
  reports: number;
  /** Tickets in the campaign the asking user can open. */
  tickets: string[];
  /**
   * False when some reports are on tickets the user can't open. Then nothing derived from
   * the whole campaign (indicators, severity, dates, total) is shown: a hidden ticket's
   * sender or subject must not leak through the group it belongs to.
   */
  complete: boolean;
  firstSeen?: string;
  lastSeen?: string;
  indicators?: Indicators;
  note?: string;
}

/** Tickets checked for access per answer; the rest count as hidden (the safe side). */
export const MAX_ACCESS_CHECKS = 200;
export const ACCESS_CAP_NOTE = `Access was checked for the first ${MAX_ACCESS_CHECKS} tickets only; reports past that are treated as hidden.`;
export const LISTING_CAP_NOTE = "There were more campaigns in storage than one answer reads, so older or smaller ones may be missing.";

export const PARTIAL_NOTE = "Some reports in this campaign are on tickets you can't open, so its shared indicators, dates and severity are hidden.";

function summarize(c: Campaign, visible: Set<string>): CampaignSummary | null {
  const tickets = c.members.filter((m) => visible.has(m));
  if (!tickets.length) return null;
  const ticket = visible.has(c.primaryKey) ? c.primaryKey : tickets[0];
  if (tickets.length < c.members.length) {
    const note = c.members.length > MAX_ACCESS_CHECKS ? `${PARTIAL_NOTE} ${ACCESS_CAP_NOTE}` : PARTIAL_NOTE;
    return { ticket, verdict: "unknown", reports: tickets.length, tickets, complete: false, note };
  }
  return {
    ticket,
    verdict: c.verdict ?? "unknown",
    reports: c.members.length,
    tickets,
    complete: true,
    firstSeen: c.firstSeen,
    lastSeen: c.lastSeen,
    indicators: indicators(c.keys),
  };
}

export const MAX_DAYS = 30;
export const MAX_CAMPAIGNS = 20;

export function clampDays(raw: unknown, fallback = 7): number {
  const n = typeof raw === "string" ? Number.parseInt(raw, 10) : typeof raw === "number" ? Math.trunc(raw) : Number.NaN;
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_DAYS) : fallback;
}

export interface CampaignList {
  days: number;
  since: string;
  campaigns: CampaignSummary[];
  totalReports: number;
  note?: string;
}

/** Campaigns with a report in the last `days` days, biggest first. */
export async function recentCampaigns(src: InsightsSource, canSee: AccessCheck, opts: { days?: unknown; now: Date }): Promise<CampaignList> {
  const days = clampDays(opts.days);
  const since = new Date(opts.now.getTime() - days * 86_400_000).toISOString();
  const listed = await src.listCampaigns();
  const recent = listed.campaigns.filter((c) => c.lastSeen >= since);
  // Biggest first, so the access-check budget goes to the campaigns that matter most.
  recent.sort((a, b) => b.members.length - a.members.length);
  const memberKeys = [...new Set(recent.flatMap((c) => c.members))];
  const visible = await canSee(memberKeys);
  const campaigns = recent
    .map((c) => summarize(c, visible))
    .filter((c): c is CampaignSummary => c !== null)
    .sort((a, b) => b.reports - a.reports || (b.lastSeen ?? "").localeCompare(a.lastSeen ?? ""));
  const shown = campaigns.slice(0, MAX_CAMPAIGNS);
  const notes = [
    ...(campaigns.length > shown.length ? [`Showing the ${MAX_CAMPAIGNS} largest of ${campaigns.length} campaigns.`] : []),
    ...(memberKeys.length > MAX_ACCESS_CHECKS ? [ACCESS_CAP_NOTE] : []),
    ...(listed.truncated ? [LISTING_CAP_NOTE] : []),
  ];
  return {
    days,
    since,
    campaigns: shown,
    totalReports: shown.reduce((n, c) => n + c.reports, 0),
    ...(notes.length ? { note: notes.join(" ") } : {}),
  };
}

const KEY_RE = /^[A-Z][A-Z0-9_]+-\d+$/;

export function normalizeIssueKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const k = raw.trim().toUpperCase();
  return KEY_RE.test(k) ? k : null;
}

export type Lookup<T> = { found: true; value: T } | { found: false; message: string };

const NOT_FOUND = (key: string): Lookup<never> => ({ found: false, message: `No triage found for ${key}, or you don't have access to it.` });

/** The campaign a ticket belongs to (any of its reports works). */
export async function campaignFor(src: InsightsSource, canSee: AccessCheck, rawKey: unknown): Promise<Lookup<CampaignSummary>> {
  const key = normalizeIssueKey(rawKey);
  if (!key) return { found: false, message: "Give a Jira issue key, like SEC-12." };
  if (!(await canSee([key])).has(key)) return NOT_FOUND(key); // same answer as "doesn't exist": no probing
  const record = await src.getRecord(key);
  const campaign = record?.campaignId ? await src.getCampaign(record.campaignId) : null;
  if (!campaign) return { found: false, message: `${key} isn't part of a campaign: no other report matched it.` };
  const visible = await canSee(campaign.members);
  const summary = summarize(campaign, visible);
  return summary ? { found: true, value: summary } : NOT_FOUND(key);
}

export interface ReportTriage {
  ticket: string;
  verdict: Verdict;
  confidence: number;
  reasons: string[];
  checkedBy: "rules" | "rules and model";
  triagedAt: string;
  /** The kinds of scam the warning signs point to, e.g. "Payment or bank-detail fraud". */
  scenarios: string[];
  /** Response steps matched to the verdict and the scenarios. */
  nextSteps: string[];
  /** Present when an agent confirmed or changed the verdict; `automaticVerdict` is what the rules said. */
  review: { automaticVerdict: Verdict; at: string } | null;
  /** Counts only reports the user can open; `complete` says whether that is all of them. */
  campaign: { ticket: string; reports: number; complete: boolean } | null;
}

/** One report's verdict and reasons. */
export async function reportTriage(src: InsightsSource, canSee: AccessCheck, rawKey: unknown): Promise<Lookup<ReportTriage>> {
  const key = normalizeIssueKey(rawKey);
  if (!key) return { found: false, message: "Give a Jira issue key, like SEC-12, or ask from the ticket itself." };
  if (!(await canSee([key])).has(key)) return NOT_FOUND(key);
  const record = await src.getRecord(key);
  if (!record) return NOT_FOUND(key);
  const campaign = record.campaignId ? await src.getCampaign(record.campaignId) : null;
  const visible = campaign ? await canSee(campaign.members) : new Set<string>();
  const seen = campaign ? campaign.members.filter((m) => visible.has(m)) : [];
  return {
    found: true,
    value: {
      ticket: key,
      verdict: record.verdict,
      confidence: record.confidence,
      reasons: record.reasons.map((r) => REASON_TEXT[r as ReportReason] ?? r),
      checkedBy: record.modelUsed ? "rules and model" : "rules",
      triagedAt: record.at,
      review: record.review ?? null,
      ...(() => {
        const pb = playbookFor(record.verdict, record.reasons);
        return { scenarios: pb.scenarios.map((s) => s.label), nextSteps: pb.steps };
      })(),
      campaign:
        campaign && campaign.members.length > 1
          ? { ticket: visible.has(campaign.primaryKey) ? campaign.primaryKey : key, reports: seen.length, complete: seen.length === campaign.members.length }
          : null,
    },
  };
}
