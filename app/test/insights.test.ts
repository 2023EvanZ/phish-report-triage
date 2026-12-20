import { test } from "node:test";
import assert from "node:assert/strict";
import type { Campaign } from "../src/core/campaign.ts";
import { campaignFor, clampDays, indicators, normalizeIssueKey, recentCampaigns, reportTriage, type InsightsSource } from "../src/insights.ts";
import type { TriageRecord } from "../src/writeback.ts";

const NOW = new Date("2026-12-13T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const camp = (id: string, members: string[], lastDaysAgo: number, keys: string[] = [], verdict: Campaign["verdict"] = "phishing"): Campaign => ({
  id, primaryKey: id, members, keys, firstSeen: daysAgo(lastDaysAgo + 1), lastSeen: daysAgo(lastDaysAgo), verdict,
});

const CAMPAIGNS = [
  camp("SEC-1", ["SEC-1", "SEC-4", "SEC-7"], 1, ["from:alerts@micros0ft-365-support.com", "site:micros0ft-365-support.com", "url:bit.ly/3xYz", "subject:action required your mailbox password expires today"]),
  camp("SEC-2", ["SEC-2"], 2, ["from:ceo.private@gmail.com"], "suspicious"),
  camp("SEC-3", ["SEC-3", "SEC-5"], 12, ["domain:old-campaign.example"]),
  camp("HR-1", ["HR-1", "HR-2"], 1, ["domain:payroll-update.example"]),
];

const record = (issueKey: string, campaignId?: string): TriageRecord => ({
  issueKey, verdict: "phishing", confidence: 0.9, score: 14, reasons: ["auth-fail", "link-text-mismatch"], escalated: false, modelUsed: false,
  ...(campaignId ? { campaignId } : {}), at: daysAgo(1),
});

const RECORDS: Record<string, TriageRecord> = { "SEC-4": record("SEC-4", "SEC-1"), "SEC-9": record("SEC-9"), "HR-2": record("HR-2", "HR-1") };

const src: InsightsSource = {
  listCampaigns: async () => ({ campaigns: CAMPAIGNS, truncated: false }),
  getRecord: async (k) => RECORDS[k] ?? null,
  getCampaign: async (id) => CAMPAIGNS.find((c) => c.id === id) ?? null,
};

// The asking user is an agent on the SEC project only.
const secAgent = async (keys: string[]) => new Set(keys.filter((k) => k.startsWith("SEC-")));

test("indicators are defanged and grouped by kind", () => {
  assert.deepEqual(indicators(CAMPAIGNS[0].keys), {
    senders: ["alerts@micros0ft-365-support[.]com"],
    senderDomains: [],
    linkSites: ["micros0ft-365-support[.]com"],
    shortLinks: ["hxxps://bit[.]ly/3xYz"],
    subjects: ["action required your mailbox password expires today"],
  });
});

test("recent campaigns: inside the window, biggest first, only what the user can open", async () => {
  const out = await recentCampaigns(src, secAgent, { now: NOW });
  assert.equal(out.days, 7);
  assert.deepEqual(out.campaigns.map((c) => c.ticket), ["SEC-1", "SEC-2"]); // SEC-3 too old, HR-1 not visible
  assert.equal(out.totalReports, 4);
  assert.doesNotMatch(JSON.stringify(out), /https?:\/\/|micros0ft-365-support\.com/);
  const month = await recentCampaigns(src, secAgent, { now: NOW, days: "30" });
  assert.deepEqual(month.campaigns.map((c) => c.ticket), ["SEC-1", "SEC-3", "SEC-2"]);
});

test("days are clamped to 1-30 with a default of 7", () => {
  assert.equal(clampDays(undefined), 7);
  assert.equal(clampDays(0), 7);
  assert.equal(clampDays(400), 30);
  assert.equal(clampDays("14"), 14);
});

test("issue keys are validated before any lookup", () => {
  assert.equal(normalizeIssueKey(" sec-12 "), "SEC-12");
  assert.equal(normalizeIssueKey("SEC-12 OR project = HR"), null);
  assert.equal(normalizeIssueKey(42), null);
});

test("campaign lookup from any member ticket", async () => {
  const out = await campaignFor(src, secAgent, "sec-4");
  assert.ok(out.found);
  assert.equal(out.value.ticket, "SEC-1");
  assert.deepEqual(out.value.tickets, ["SEC-1", "SEC-4", "SEC-7"]);
  const lone = await campaignFor(src, secAgent, "SEC-9");
  assert.equal(lone.found, false);
});

test("a ticket the user can't open looks exactly like one that doesn't exist", async () => {
  const hidden = await reportTriage(src, secAgent, "HR-2");
  const missing = await reportTriage(src, secAgent, "SEC-404");
  assert.equal(hidden.found, false);
  assert.equal(missing.found, false);
  assert.equal(!hidden.found && hidden.message.replace("HR-2", "X"), !missing.found && missing.message.replace("SEC-404", "X"));
  assert.equal((await campaignFor(src, secAgent, "HR-2")).found, false);
});

test("report triage gives readable reasons and the campaign", async () => {
  const out = await reportTriage(src, secAgent, "SEC-4");
  assert.ok(out.found);
  assert.equal(out.value.checkedBy, "rules");
  assert.ok(out.value.reasons.every((r) => r.includes(" ")), "reason codes are turned into sentences");
  assert.deepEqual(out.value.campaign, { ticket: "SEC-1", reports: 3, complete: true });
});

// A campaign that spans a project the user can't open: SEC-50 (visible) and HR-50 (hidden).
const MIXED = camp("HR-50", ["HR-50", "SEC-50"], 1, ["from:hidden-sender@secret-lure.example", "subject:hr only payroll lure"]);
const mixedSrc: InsightsSource = {
  listCampaigns: async () => ({ campaigns: [MIXED], truncated: false }),
  getRecord: async (k) => (k === "SEC-50" ? record("SEC-50", "HR-50") : null),
  getCampaign: async () => MIXED,
};

test("a campaign that includes hidden tickets leaks none of their indicators, dates, severity or total", async () => {
  const list = await recentCampaigns(mixedSrc, secAgent, { now: NOW });
  const one = await campaignFor(mixedSrc, secAgent, "SEC-50");
  const tri = await reportTriage(mixedSrc, secAgent, "SEC-50");
  for (const out of [list, one, tri]) {
    const json = JSON.stringify(out);
    assert.doesNotMatch(json, /secret-lure|hidden-sender|payroll|HR-50/, json);
  }
  const c = list.campaigns[0];
  assert.equal(c.complete, false);
  assert.equal(c.reports, 1);
  assert.equal(c.verdict, "unknown");
  assert.equal(c.indicators, undefined);
  assert.equal(c.firstSeen, undefined);
  assert.ok(c.note);
  assert.ok(tri.found);
  assert.deepEqual(tri.value.campaign, { ticket: "SEC-50", reports: 1, complete: false });
});

test("an admin who can open every ticket gets the full campaign", async () => {
  const all = async (keys: string[]) => new Set(keys);
  const one = await campaignFor(mixedSrc, all, "SEC-50");
  assert.ok(one.found);
  assert.equal(one.value.complete, true);
  assert.equal(one.value.reports, 2);
  assert.deepEqual(one.value.indicators?.subjects, ["hr only payroll lure"]);
});

test("a failed access check counts as hidden, so the answer gets less detailed, not leakier", async () => {
  const flaky = async (keys: string[]) => new Set(keys.filter((k) => k === "SEC-50"));
  const out = await campaignFor(mixedSrc, flaky, "SEC-50");
  assert.ok(out.found);
  assert.equal(out.value.complete, false);
});

test("listing and access-check limits are disclosed, never silent", async () => {
  const big = camp("BIG-1", Array.from({ length: 250 }, (_, i) => `BIG-${i + 1}`), 1);
  const truncatedSrc: InsightsSource = { ...src, listCampaigns: async () => ({ campaigns: [big], truncated: true }) };
  const capped = async (keys: string[]) => new Set(keys.slice(0, 200));
  const list = await recentCampaigns(truncatedSrc, capped, { now: NOW });
  assert.match(list.note ?? "", /first 200 tickets/);
  assert.match(list.note ?? "", /more campaigns in storage/);
  assert.equal(list.campaigns[0].complete, false);
  assert.match(list.campaigns[0].note ?? "", /first 200 tickets/);
  const plain = await recentCampaigns(src, secAgent, { now: NOW });
  assert.equal(plain.note, undefined);
});
