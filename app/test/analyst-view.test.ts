import { test } from "node:test";
import assert from "node:assert/strict";
import { analystView } from "../src/analyst-view.ts";
import type { CampaignSummary, ReportTriage } from "../src/insights.ts";

const tri = (over: Partial<ReportTriage> = {}): { found: true; value: ReportTriage } => ({
  found: true,
  value: { ticket: "SEC-4", verdict: "phishing", confidence: 0.9, reasons: ["Failed email authentication"], checkedBy: "rules", triagedAt: "2026-12-19T10:00:00Z", review: null, scenarios: [], nextSteps: ["Block the sender domains"], campaign: null, ...over } as ReportTriage,
});
const camp = (over: Partial<CampaignSummary> = {}): { found: true; value: CampaignSummary } => ({
  found: true,
  value: {
    ticket: "SEC-1", verdict: "phishing", reports: 3, tickets: ["SEC-1", "SEC-4", "SEC-7"], complete: true, firstSeen: "2026-12-18T00:00:00Z", lastSeen: "2026-12-19T00:00:00Z",
    indicators: { senders: ["a@evil[.]example"], senderDomains: [], linkSites: ["evil[.]example"], shortLinks: [], subjects: ["pay now"] },
    ...over,
  },
});
const MISSING = { found: false as const, message: "No triage found" };

test("phishing: red banner, reasons, campaign with non-empty indicator groups, next steps", () => {
  const v = analystView(tri(), camp(), { inScope: true });
  assert.equal(v.state, "triaged");
  assert.equal(v.appearance, "error");
  assert.match(v.confidenceText!, /Heuristic confidence 90%/);
  assert.deepEqual(v.campaign?.indicators.map((g) => g.label), ["Senders", "Link sites", "Subjects"]);
  assert.ok(v.nextSteps.some((s) => s.includes("Block")));
});

test("a lone report shows no campaign section", () => {
  const v = analystView(tri(), camp({ reports: 1, tickets: ["SEC-4"] }), { inScope: true });
  assert.equal(v.campaign, undefined);
});

test("a partial campaign shows the note and no indicators", () => {
  const v = analystView(tri(), camp({ complete: false, reports: 1, tickets: ["SEC-4"], indicators: undefined, firstSeen: undefined, lastSeen: undefined, note: "hidden" }), { inScope: true });
  assert.equal(v.campaign?.complete, false);
  assert.deepEqual(v.campaign?.indicators, []);
  assert.equal(v.campaign?.note, "hidden");
});

test("no record: pending on a phishing report, a clear message elsewhere", () => {
  assert.equal(analystView(MISSING, null, { inScope: true }).state, "pending");
  assert.equal(analystView(MISSING, null, { inScope: false }).state, "not-a-report");
});

test("safe and suspicious get their own wording and steps", () => {
  const safe = analystView(tri({ verdict: "safe", confidence: 0.8, nextSteps: ["Confirm with a quick look"] }), null, { inScope: true });
  assert.equal(safe.appearance, "success");
  assert.ok(safe.nextSteps[0].startsWith("Confirm"));
  assert.equal(analystView(tri({ verdict: "suspicious" }), null, { inScope: true }).appearance, "warning");
});

test("the banner names the verdict and the kind of scam", () => {
  const v = analystView(tri({ scenarios: ["Password or code theft"] }), null, { inScope: true });
  assert.equal(v.headline, "Phishing: password or code theft");
  assert.equal(v.summary, "The automatic check rated this report phishing.");
  assert.equal(analystView(tri(), null, { inScope: true }).headline, "Phishing");
  assert.equal(analystView(tri({ verdict: "safe" }), null, { inScope: true }).headline, "No strong warning signs");
});

test("long campaigns are capped with a note", () => {
  const tickets = Array.from({ length: 30 }, (_, i) => `SEC-${i + 1}`);
  const v = analystView(tri(), camp({ reports: 30, tickets }), { inScope: true });
  assert.equal(v.campaign?.tickets.length, 15);
  assert.match(v.campaign?.note ?? "", /15 of 30/);
});
