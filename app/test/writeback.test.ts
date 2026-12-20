import { test } from "node:test";
import assert from "node:assert/strict";
import { JiraError, type IssueSnapshot, type JiraClient } from "../src/jira.ts";
import { ALL_LABELS, buildComment, defang } from "../src/present.ts";
import { processReport, readConfig } from "../src/writeback.ts";
import { memoryTriageStore } from "../src/memory-store.ts";
import { triageWithRules } from "../src/core/index.ts";

const PHISH_TEXT = [
  'From: "Microsoft 365 Admin" <alerts@micros0ft-365-support.com>',
  "Authentication-Results: mx.acme.com; spf=fail; dkim=none; dmarc=fail",
  "",
  "Your password will expire within 24 hours. Confirm your password to keep access: [Keep password](http://193.42.11.8/owa/login.php)",
].join("\n");

const doc = (text: string) => ({ type: "doc", version: 1, content: text.split("\n").map((t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] })) });

function fakeJira(issue: IssueSnapshot | null, fail: Partial<Record<keyof JiraClient, Error>> = {}) {
  const calls: { op: string; args: unknown[] }[] = [];
  const op = (name: keyof JiraClient) => async (...args: unknown[]) => {
    calls.push({ op: name, args });
    if (fail[name]) throw fail[name];
    return name === "getIssue" ? issue : undefined;
  };
  const jira = {
    getIssue: op("getIssue"), addInternalComment: op("addInternalComment"), updateLabels: op("updateLabels"), setPriority: op("setPriority"),
    addPublicComment: op("addPublicComment"), linkDuplicate: op("linkDuplicate"), resolve: async (...args: unknown[]) => (await op("resolve")(...args), true),
  } as JiraClient;
  return { jira, calls };
}

const memoryStore = memoryTriageStore;

const issue = (over: Partial<IssueSnapshot> = {}): IssueSnapshot => ({
  key: "SEC-1", summary: "Phishing?", description: doc(PHISH_TEXT), projectKey: "SEC", projectTypeKey: "service_desk", requestTypeName: "Report a suspicious email", labels: [], ...over,
});

const CONFIG = { orgDomains: ["acme.com"], projectKeys: [] };
const NOW = () => new Date("2026-12-13T10:00:00Z");

test("a phishing report gets an internal comment, the phishing label and High priority", async () => {
  const { jira, calls } = fakeJira(issue({ labels: ["phish-triage-safe"] }));
  const { store, records } = memoryStore();
  const out = await processReport("SEC-1", { jira, store, config: CONFIG, now: NOW });
  assert.equal(out.status, "done");
  assert.deepEqual(calls.map((c) => c.op), ["getIssue", "addInternalComment", "updateLabels", "setPriority", "addPublicComment"]);
  assert.deepEqual(calls[2].args, ["SEC-1", ["phish-triage-phishing"], ["phish-triage-safe"]]);
  assert.deepEqual(calls[3].args, ["SEC-1", "High"]);
  assert.equal(records[0].verdict, "phishing");
  assert.equal(records[0].at, "2026-12-13T10:00:00.000Z");
});

test("a second delivery of the same event does nothing", async () => {
  const { jira, calls } = fakeJira(issue());
  const { store } = memoryStore();
  await processReport("SEC-1", { jira, store, config: CONFIG });
  const again = await processReport("SEC-1", { jira, store, config: CONFIG });
  assert.deepEqual(again, { status: "skipped", reason: "already-done" });
  assert.equal(calls.filter((c) => c.op === "addInternalComment").length, 1);
});

test("issues outside Jira Service Management, or outside configured projects, are skipped without writes", async () => {
  const sw = fakeJira(issue({ projectTypeKey: "software" }));
  assert.deepEqual(await processReport("SEC-1", { jira: sw.jira, store: memoryStore().store, config: CONFIG }), { status: "skipped", reason: "out-of-scope" });
  assert.deepEqual(sw.calls.map((c) => c.op), ["getIssue"]);

  const other = fakeJira(issue({ projectKey: "HR" }));
  const out = await processReport("SEC-1", { jira: other.jira, store: memoryStore().store, config: { ...CONFIG, projectKeys: ["SEC"] } });
  assert.deepEqual(out, { status: "skipped", reason: "out-of-scope" });
});

test("a temporary comment failure asks for a retry, and the retry posts it once", async () => {
  const { jira, calls } = fakeJira(issue(), { addInternalComment: new Error("HTTP 500") });
  const { store, records } = memoryStore();
  const out = await processReport("SEC-1", { jira, store, config: CONFIG, now: NOW });
  assert.equal(out.status, "retry");
  assert.equal(records.length, 0);
  // The other steps went ahead; the retry only does what's left.
  const ok = fakeJira(issue());
  const again = await processReport("SEC-1", { jira: ok.jira, store, config: CONFIG, now: NOW, retry: true });
  assert.equal(again.status, "done");
  assert.deepEqual(ok.calls.map((c) => c.op), ["getIssue", "addInternalComment"]);
  assert.equal(calls.filter((c) => c.op === "addPublicComment").length, 1);
});

test("label or priority failures are warnings: the verdict is already on the ticket", async () => {
  const { jira } = fakeJira(issue(), { setPriority: new JiraError("setPriority", 400, "priority not found") });
  const { store, progress } = memoryStore();
  const out = await processReport("SEC-1", { jira, store, config: CONFIG });
  assert.equal(out.status, "done");
  assert.match((out as { warnings: string[] }).warnings[0], /priority not found/);
  assert.equal((progress.get("SEC-1") as { status: string }).status, "done");
});

test("a storage failure after commenting is retried without a second comment", async () => {
  const { jira, calls } = fakeJira(issue());
  const { store, records } = memoryStore();
  const save = store.save;
  store.save = async () => {
    throw new Error("kvs down");
  };
  const out = await processReport("SEC-1", { jira, store, config: CONFIG, now: NOW });
  assert.equal(out.status, "retry");
  store.save = save;
  const again = await processReport("SEC-1", { jira, store, config: CONFIG, now: NOW, retry: true });
  assert.equal(again.status, "done");
  assert.equal(records.length, 1);
  assert.equal(calls.filter((c) => c.op === "addInternalComment").length, 1);
  assert.equal(calls.filter((c) => c.op === "addPublicComment").length, 1);
});

test("safe verdicts don't touch priority", async () => {
  const benign = doc("From: Sam <sam@acme.com>\nAuthentication-Results: mx; spf=pass; dkim=pass; dmarc=pass\n\nlunch at 12?");
  const { jira, calls } = fakeJira(issue({ description: benign }));
  await processReport("SEC-1", { jira, store: memoryStore().store, config: CONFIG });
  assert.deepEqual(calls.map((c) => c.op), ["getIssue", "addInternalComment", "updateLabels", "addPublicComment"]);
  assert.deepEqual(calls[2].args, ["SEC-1", ["phish-triage-safe"], []]);
});

test("the comment defangs links and never makes them clickable", () => {
  const { features, rules, escalation } = triageWithRules({ text: PHISH_TEXT }, { orgDomains: ["acme.com"] });
  const adf = buildComment(rules, features, { escalation, modelUsed: false });
  const json = JSON.stringify(adf);
  assert.doesNotMatch(json, /"type":"link"/);
  assert.doesNotMatch(json, /http:\/\/193\.42/);
  assert.match(json, /hxxp:\/\/193\[\.\]42\[\.\]11\[\.\]8\/owa\/login\.php/);
  assert.match(json, /alerts@micros0ft-365-support\[\.\]com/);
  assert.match(json, /"panelType":"error"/);
  assert.match(json, /Checked by rules only: the evidence was overwhelming/);
});

test("defang and config parsing", () => {
  assert.equal(defang("https://login.evil.example/a.b?x=1"), "hxxps://login[.]evil[.]example/a.b?x=1");
  assert.equal(defang("HTTP://x.y/"), "HXXP://x[.]y/");
  assert.deepEqual(readConfig({ ORG_DOMAINS: " Acme.com, acme.co.uk ", TRIAGE_PROJECTS: "sec,it" }), {
    orgDomains: ["acme.com", "acme.co.uk"], projectKeys: ["SEC", "IT"], reporterReply: true, autoResolveDuplicates: false,
  });
  assert.deepEqual(readConfig({ REPORTER_REPLY: "off", AUTO_RESOLVE_DUPLICATES: "on" }), {
    orgDomains: [], projectKeys: [], reporterReply: false, autoResolveDuplicates: true,
  });
  assert.equal(ALL_LABELS.length, 3);
});
