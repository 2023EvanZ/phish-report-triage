import { test } from "node:test";
import assert from "node:assert/strict";
import { buildQueue, QUEUE_JQL } from "../src/review-queue.ts";
import type { TriageRecord } from "../src/writeback.ts";

const rec = (issueKey: string, verdict: TriageRecord["verdict"], at: string, over: Partial<TriageRecord> = {}): TriageRecord => ({
  issueKey, verdict, confidence: 0.5, score: 6, reasons: ["urgency-language"], escalated: false, modelUsed: false, at, ...over,
});
const issues = (...keys: string[]) => keys.map((key) => ({ key, summary: `Request ${key}` }));

test("phishing comes first, then the longest waiting", () => {
  const records = new Map([
    ["S-1", rec("S-1", "suspicious", "2026-12-20T08:00:00Z")],
    ["S-2", rec("S-2", "phishing", "2026-12-20T10:00:00Z", { reasons: ["credential-request", "auth-fail"] })],
    ["S-3", rec("S-3", "phishing", "2026-12-20T09:00:00Z", { campaignId: "S-3" })],
  ]);
  const q = buildQueue(issues("S-1", "S-2", "S-3"), records, { truncated: false });
  assert.deepEqual(q.decide.map((i) => i.key), ["S-3", "S-2", "S-1"]);
  assert.equal(q.decide[0].inCampaign, true);
  assert.equal(q.decide[1].looksLike, "Password or code theft");
  assert.equal(q.decide[1].reason, "The pasted headers show failed email authentication (SPF, DKIM or DMARC)");
  assert.equal(q.note, undefined);
});

test("reviewed, safe and unrecorded tickets drop off; empty reports get their own list", () => {
  const records = new Map<string, TriageRecord | null>([
    ["S-1", rec("S-1", "phishing", "t1", { review: { automaticVerdict: "phishing", at: "t2" } })],
    ["S-2", rec("S-2", "safe", "t1")],
    ["S-3", null],
    ["S-4", rec("S-4", "suspicious", "t1", { reasons: ["too-little-content"] })],
  ]);
  const q = buildQueue(issues("S-1", "S-2", "S-3", "S-4", "S-5"), records, { truncated: true });
  assert.deepEqual(q.decide, []);
  assert.deepEqual(q.needEmail.map((i) => i.key), ["S-4"]);
  assert.equal(q.needEmail[0].looksLike, undefined);
  assert.match(q.note ?? "", /oldest 100/);
});

test("reporter-written summaries are capped", () => {
  const q = buildQueue([{ key: "S-1", summary: "x".repeat(5000) }], new Map([["S-1", rec("S-1", "phishing", "t")]]), { truncated: false });
  assert.ok(q.decide[0].summary.length <= 121);
});

test("the queue only asks Jira for open tickets the app flagged", () => {
  assert.match(QUEUE_JQL, /labels in \("phish-triage-phishing", "phish-triage-suspicious"\)/);
  assert.match(QUEUE_JQL, /statusCategory != Done/);
});
