import { test } from "node:test";
import assert from "node:assert/strict";
import { isTriageComment, JiraError, type IssueSnapshot, type JiraClient } from "../src/jira.ts";
import { memoryTriageStore } from "../src/memory-store.ts";
import { decideBegin, freshProgress, isTransient, LEASE_MS, MAX_ATTEMPTS, processReport, type CampaignStore, type Progress } from "../src/writeback.ts";

const PHISH = [
  'From: "Microsoft 365 Admin" <alerts@micros0ft-365-support.com>',
  "Authentication-Results: mx.acme.com; spf=fail; dkim=none; dmarc=fail",
  "",
  "Your password will expire within 24 hours. Confirm your password to keep access: [Keep password](http://193.42.11.8/owa/login.php)",
].join("\n");
const doc = (t: string) => ({ type: "doc", version: 1, content: t.split("\n").map((l) => ({ type: "paragraph", content: l ? [{ type: "text", text: l }] : [] })) });
const ISSUE: IssueSnapshot = { key: "SEC-1", summary: "Phishing?", description: doc(PHISH), projectKey: "SEC", projectTypeKey: "service_desk", requestTypeName: "Report a suspicious email", labels: [], priorityName: "Medium" };
const CONFIG = { orgDomains: ["acme.com"], projectKeys: [] };
const T0 = new Date("2026-12-20T10:00:00Z");
const at = (ms: number) => () => new Date(T0.getTime() + ms);

/** A Jira fake whose ops can be made to fail a given number of times. */
function jiraFake(failures: Partial<Record<keyof JiraClient, { times: number; error: Error }>> = {}) {
  const calls: string[] = [];
  const posted: string[] = []; // internal comments actually on the ticket
  const op = (name: keyof JiraClient, ret?: unknown) => async (...args: unknown[]) => {
    calls.push(name);
    const f = failures[name];
    if (f && f.times > 0) {
      f.times--;
      throw f.error;
    }
    if (name === "addInternalComment") posted.push(args[0] as string);
    return ret;
  };
  const jira: JiraClient = {
    getIssue: op("getIssue", ISSUE) as JiraClient["getIssue"],
    addInternalComment: op("addInternalComment") as JiraClient["addInternalComment"],
    updateLabels: op("updateLabels") as JiraClient["updateLabels"],
    setPriority: op("setPriority") as JiraClient["setPriority"],
    addPublicComment: op("addPublicComment") as JiraClient["addPublicComment"],
    linkDuplicate: op("linkDuplicate") as JiraClient["linkDuplicate"],
    resolve: op("resolve", true) as JiraClient["resolve"],
    hasTriageComment: async (k) => posted.includes(k),
  };
  return { jira, calls, posted };
}

const e500 = () => new JiraError("op", 500, "server error");
const e429 = () => new JiraError("op", 429, "rate limited");

test("which errors are worth retrying", () => {
  assert.equal(isTransient(e500()), true);
  assert.equal(isTransient(e429()), true);
  assert.equal(isTransient(new JiraError("op", 403, "forbidden")), false);
  assert.equal(isTransient(new JiraError("op", 400, "bad")), false);
  assert.equal(isTransient(new Error("socket hang up")), true);
});

test("claim rules: done stays done, a live attempt is left alone, a retry or a dead attempt resumes", () => {
  assert.deepEqual(decideBegin({ at: "2026-12-01" }, T0, false), { kind: "skip", reason: "already-done" }); // claims from before this change
  assert.deepEqual(decideBegin({ ...freshProgress(T0), status: "done" }, T0, true), { kind: "skip", reason: "already-done" });
  const live = freshProgress(T0);
  assert.deepEqual(decideBegin(live, at(60_000)(), false), { kind: "skip", reason: "in-progress" });
  const retried = decideBegin(live, at(60_000)(), true);
  assert.equal(retried.kind, "resume");
  assert.equal(retried.kind === "resume" && retried.progress.attempts, 2);
  assert.equal(decideBegin(live, at(LEASE_MS + 1)(), false).kind, "resume");
});

test("a crash right after the comment is posted doesn't post it twice", async () => {
  const { jira, posted } = jiraFake();
  const { store, records } = memoryTriageStore();
  // Progress can't be saved after the comment: the attempt dies there.
  const checkpoint = store.checkpoint;
  let saves = 0;
  store.checkpoint = async (k, p) => {
    if (p.done.includes("comment") && saves++ === 0) throw new Error("function timed out");
    return checkpoint(k, p);
  };
  await assert.rejects(processReport("SEC-1", { jira, store, config: CONFIG, now: at(0) }));
  assert.equal(posted.length, 1);
  const out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(30_000), retry: true });
  assert.equal(out.status, "done");
  assert.equal(posted.length, 1);
  assert.equal(records.length, 1);
});

test("a report whose attempt died is picked up by the next event instead of staying on 'Checking'", async () => {
  const { jira } = jiraFake();
  const { store, records, progress } = memoryTriageStore();
  progress.set("SEC-1", { ...freshProgress(T0), done: [] }); // claimed, then nothing
  assert.deepEqual(await processReport("SEC-1", { jira, store, config: CONFIG, now: at(60_000) }), { status: "skipped", reason: "in-progress" });
  const out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(LEASE_MS + 1) });
  assert.equal(out.status, "done");
  assert.equal(records.length, 1);
});

test("rate limits are retried and each step still happens exactly once", async () => {
  const { jira, calls } = jiraFake({ updateLabels: { times: 1, error: e429() }, addPublicComment: { times: 2, error: e500() } });
  const { store, records } = memoryTriageStore();
  let out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(0) });
  assert.equal(out.status, "retry");
  assert.equal(out.status === "retry" && out.retryAfterSeconds, 30);
  out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(30_000), retry: true });
  assert.equal(out.status, "retry");
  out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(90_000), retry: true });
  assert.equal(out.status, "done");
  assert.equal(records.length, 1);
  assert.equal(calls.filter((c) => c === "addInternalComment").length, 1);
  assert.equal(calls.filter((c) => c === "setPriority").length, 1);
  assert.equal(calls.filter((c) => c === "updateLabels").length, 2); // failed once, then succeeded
});

test("after the last attempt, what still fails becomes a warning and the verdict is saved", async () => {
  const { jira } = jiraFake({ addPublicComment: { times: 99, error: e500() } });
  const { store, records } = memoryTriageStore();
  let out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(0) });
  for (let i = 1; out.status === "retry" && i < 10; i++) out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(i * 60_000), retry: true });
  assert.equal(out.status, "done");
  assert.ok(out.status === "done" && out.warnings.some((w) => /reply: .*500/.test(w)));
  assert.equal(records.length, 1);
});

test("a permanent failure (no permission) is a warning straight away, not a retry", async () => {
  const { jira } = jiraFake({ setPriority: { times: 1, error: new JiraError("setPriority", 403, "forbidden") } });
  const out = await processReport("SEC-1", { jira, store: memoryTriageStore().store, config: CONFIG, now: at(0) });
  assert.equal(out.status, "done");
  assert.ok(out.status === "done" && out.warnings.some((w) => /403/.test(w)));
});

test("the verdict is fixed on the first attempt: a retry reuses it", async () => {
  const { jira, calls } = jiraFake({ addPublicComment: { times: 1, error: e500() } });
  const { store, progress } = memoryTriageStore();
  await processReport("SEC-1", { jira, store, config: CONFIG, now: at(0) });
  const saved = progress.get("SEC-1") as Progress;
  assert.equal(saved.result?.verdict, "phishing");
  progress.set("SEC-1", { ...saved, result: { ...saved.result!, verdict: "suspicious" } });
  const out = await processReport("SEC-1", { jira, store, config: CONFIG, now: at(30_000), retry: true });
  assert.equal(out.status === "done" && out.record.verdict, "suspicious");
  assert.equal(calls.filter((c) => c === "getIssue").length, 2);
});

test("a campaign storage hiccup is retried before anything reaches the ticket", async () => {
  const { jira, calls } = jiraFake();
  const { store } = memoryTriageStore();
  let fail = true;
  const campaigns: CampaignStore = {
    join: async (k, _keys, now) => {
      if (fail) throw new Error("kvs busy");
      return { id: k, primaryKey: k, members: [k], keys: [], firstSeen: now.toISOString(), lastSeen: now.toISOString() };
    },
  };
  const out = await processReport("SEC-1", { jira, store, campaigns, config: CONFIG, now: at(0) });
  assert.equal(out.status, "retry");
  assert.deepEqual(calls, ["getIssue"]);
  fail = false;
  const again = await processReport("SEC-1", { jira, store, campaigns, config: CONFIG, now: at(30_000), retry: true });
  assert.equal(again.status === "done" && again.record.campaignId, "SEC-1");
});

test("attempts are capped", () => {
  assert.ok(MAX_ATTEMPTS >= 3 && MAX_ATTEMPTS <= 5);
});

test("only the app's own verdict panel counts as its triage comment", () => {
  const panel = { type: "panel", content: [{ type: "paragraph", content: [{ type: "text", text: "Phish Report Triage: " }] }] };
  assert.equal(isTriageComment({ author: { accountType: "app" }, body: { content: [panel] } }), true);
  assert.equal(isTriageComment({ author: { accountType: "atlassian" }, body: { content: [panel] } }), false); // a person quoting it
  assert.equal(isTriageComment({ author: { accountType: "app" }, body: { content: [{ type: "paragraph" }] } }), false); // a campaign note or review
});

test("the trigger asks for one report at a time per site", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
  assert.match(src, /concurrency: \{ key: "triage", limit: 1 \}/);
});
