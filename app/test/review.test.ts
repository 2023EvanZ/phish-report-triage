import { test } from "node:test";
import assert from "node:assert/strict";
import type { Campaign } from "../src/core/campaign.ts";
import type { IssueSnapshot, JiraClient } from "../src/jira.ts";
import { buildReviewComment, reviewVerdict, type ReviewDeps } from "../src/correction.ts";
import { analystView, reviewActions } from "../src/analyst-view.ts";
import { portalView } from "../src/portal-view.ts";
import type { TriageRecord } from "../src/writeback.ts";

const NOW = new Date("2026-12-20T15:00:00Z");

const rec = (issueKey: string, verdict: TriageRecord["verdict"], over: Partial<TriageRecord> = {}): TriageRecord => ({
  issueKey, verdict, confidence: 0.5, score: 5, reasons: ["urgency-language"], escalated: false, modelUsed: false, at: "2026-12-20T10:00:00Z", ...over,
});

function setup(opts: { records?: TriageRecord[]; campaign?: Campaign; canEdit?: boolean; issue?: Partial<IssueSnapshot>; failComment?: boolean } = {}) {
  const records = new Map((opts.records ?? [rec("SEC-1", "suspicious")]).map((r) => [r.issueKey, r]));
  let campaign = opts.campaign ?? null;
  const calls: { op: string; args: unknown[] }[] = [];
  const op = (name: string, ret?: unknown) => async (...args: unknown[]) => {
    calls.push({ op: name, args });
    if (name === "addInternalComment" && opts.failComment) throw new Error("boom");
    return ret;
  };
  const issue: IssueSnapshot = { key: "SEC-1", summary: "x", description: null, projectKey: "SEC", projectTypeKey: "service_desk", labels: ["phish-triage-suspicious"], priorityName: "Medium", ...opts.issue };
  const jira = {
    getIssue: op("getIssue", issue), addInternalComment: op("addInternalComment"), updateLabels: op("updateLabels"), setPriority: op("setPriority"),
    addPublicComment: op("addPublicComment"), linkDuplicate: op("linkDuplicate"), resolve: op("resolve", true),
  } as unknown as JiraClient;
  const deps: ReviewDeps = {
    jira,
    getRecord: async (k) => records.get(k) ?? null,
    saveRecord: async (r) => void records.set(r.issueKey, r),
    getCampaign: async () => campaign,
    saveCampaign: async (c) => void (campaign = c),
    canEdit: async () => opts.canEdit ?? true,
    now: () => NOW,
  };
  return { deps, calls, records, campaign: () => campaign };
}

test("changing suspicious to phishing swaps the label, raises priority, comments and saves the review", async () => {
  const { deps, calls, records } = setup();
  const out = await reviewVerdict("SEC-1", "phishing", "acc-1", deps);
  assert.ok(out.ok);
  assert.deepEqual(calls.map((c) => c.op), ["getIssue", "addInternalComment", "updateLabels", "setPriority"]);
  assert.deepEqual(calls[2].args, ["SEC-1", ["phish-triage-phishing"], ["phish-triage-suspicious"]]);
  assert.deepEqual(calls[3].args, ["SEC-1", "High"]);
  const saved = records.get("SEC-1")!;
  assert.equal(saved.verdict, "phishing");
  assert.deepEqual(saved.review, { automaticVerdict: "suspicious", at: NOW.toISOString() });
});

test("the comment names the reviewer with a mention and keeps what the check said", () => {
  const adf = buildReviewComment("safe", "phishing", "phishing", "acc-1") as any;
  const nodes = adf.content[0].content;
  assert.ok(nodes.some((n: any) => n.type === "mention" && n.attrs.id === "acc-1"));
  const text = nodes.map((n: any) => n.text ?? "").join("");
  assert.match(text, /changed from phishing to safe by \. The automatic check had rated it phishing\./);
});

test("marking safe never lowers priority and stores no account id", async () => {
  const { deps, calls, records } = setup({ records: [rec("SEC-1", "phishing")], issue: { labels: ["phish-triage-phishing"], priorityName: "High" } });
  const out = await reviewVerdict("SEC-1", "safe", "acc-1", deps);
  assert.ok(out.ok);
  assert.ok(!calls.some((c) => c.op === "setPriority"));
  assert.doesNotMatch(JSON.stringify(records.get("SEC-1")), /acc-1/);
});

test("confirming the automatic verdict marks it reviewed without touching labels", async () => {
  const { deps, calls, records } = setup();
  const out = await reviewVerdict("SEC-1", "suspicious", "acc-1", deps);
  assert.ok(out.ok);
  assert.ok(!calls.some((c) => c.op === "updateLabels"));
  assert.equal(records.get("SEC-1")!.review?.automaticVerdict, "suspicious");
  const again = await reviewVerdict("SEC-1", "suspicious", "acc-1", deps);
  assert.equal(again.ok, false);
});

test("a second change keeps the original automatic verdict", async () => {
  const { deps, records } = setup();
  await reviewVerdict("SEC-1", "phishing", "a", deps);
  await reviewVerdict("SEC-1", "safe", "b", deps);
  assert.equal(records.get("SEC-1")!.review?.automaticVerdict, "suspicious");
});

test("someone who can't edit the ticket can't review it, and nothing is written", async () => {
  const { deps, calls } = setup({ canEdit: false });
  const out = await reviewVerdict("SEC-1", "safe", "acc-1", deps);
  assert.equal(out.ok, false);
  assert.equal(calls.length, 0);
});

test("bad verdicts and unchecked reports are refused", async () => {
  const { deps } = setup({ records: [] });
  for (const bad of ["evil", undefined, 3, "PHISHING"]) assert.equal((await reviewVerdict("SEC-1", bad, "a", deps)).ok, false);
  assert.equal((await reviewVerdict("SEC-1", "safe", "a", deps)).ok, false);
});

test("if the audit comment fails, nothing else changes", async () => {
  const { deps, calls, records } = setup({ failComment: true });
  await assert.rejects(reviewVerdict("SEC-1", "phishing", "a", deps));
  assert.ok(!calls.some((c) => c.op === "updateLabels"));
  assert.equal(records.get("SEC-1")!.review, undefined);
});

test("the campaign verdict is recomputed from its reports", async () => {
  const campaign: Campaign = { id: "SEC-1", primaryKey: "SEC-1", members: ["SEC-1", "SEC-2"], keys: [], firstSeen: "", lastSeen: "", verdict: "phishing" };
  const { deps, campaign: current } = setup({ records: [rec("SEC-1", "phishing", { campaignId: "SEC-1" }), rec("SEC-2", "suspicious", { campaignId: "SEC-1" })], campaign, issue: { labels: ["phish-triage-phishing"] } });
  await reviewVerdict("SEC-1", "safe", "a", deps);
  assert.equal(current()!.verdict, "suspicious");
  await reviewVerdict("SEC-1", "phishing", "a", deps);
  assert.equal(current()!.verdict, "phishing");
});

test("the panel offers confirm-or-change before review, and change only after", () => {
  assert.deepEqual(reviewActions("suspicious", false).map((a) => a.label), ["Mark phishing", "Investigate", "Mark safe"]);
  assert.deepEqual(reviewActions("phishing", false).map((a) => a.label), ["Confirm phishing", "Investigate", "Mark safe"]);
  assert.deepEqual(reviewActions("safe", false).map((a) => a.label), ["Mark phishing", "Investigate", "Confirm safe"]);
  // Exactly one primary button before review, matching the check; none after.
  assert.deepEqual(reviewActions("suspicious", false).filter((a) => a.primary).map((a) => a.verdict), ["suspicious"]);
  assert.equal(reviewActions("safe", true).some((a) => a.primary), false);
  assert.deepEqual(reviewActions("safe", true).map((a) => a.verdict), ["phishing", "suspicious"]);
  const v = analystView({ found: true, value: { ticket: "SEC-1", verdict: "safe", confidence: 0.9, reasons: [], checkedBy: "rules", triagedAt: "t", review: { automaticVerdict: "phishing", at: "r" }, scenarios: [], nextSteps: ["Confirm"], campaign: null } }, null, { inScope: true });
  assert.equal(v.headline, "The help desk checked this report: not phishing");
  assert.match(v.confidenceText ?? "", /automatic check had rated it phishing/);
  assert.equal(v.reviewText, "r");
});

test("the reporter's portal panel says the help desk checked it", () => {
  const view = portalView(rec("SEC-1", "safe", { review: { automaticVerdict: "suspicious", at: "t" } }), null);
  assert.equal(view.title, "The help desk checked this email: it isn't phishing");
  assert.equal(portalView(rec("SEC-1", "safe"), null).title, "No signs of phishing found");
});
