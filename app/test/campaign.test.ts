import { test } from "node:test";
import assert from "node:assert/strict";
import { campaignKeys, joinCampaign, normalizeSubject, type CampaignKv } from "../src/core/campaign.ts";
import { extractFeatures } from "../src/core/index.ts";
import type { IssueSnapshot, JiraClient } from "../src/jira.ts";
import { buildReporterReply } from "../src/present.ts";
import { processReport, type CampaignStore, type TriageRecord, type TriageStore } from "../src/writeback.ts";

const OPTS = { orgDomains: ["acme.com"] };

// The same credential-phish sent to several employees: rotating sender, same link host.
const phish = (n: number, sender = `noreply${n}@micros0ft-365-support.com`) =>
  [
    `From: "Microsoft 365 Admin" <${sender}>`,
    "Authentication-Results: mx.acme.com; spf=fail; dkim=none; dmarc=fail",
    "Subject: Action required: your mailbox password expires today",
    "",
    `Hi employee${n}, confirm your password: [Keep password](https://login.micros0ft-365-support.com/owa?u=${n})`,
  ].join("\n");

const NEWSLETTER = [
  'From: "Acme News" <news@acme.com>',
  "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
  "Subject: This week at Acme",
  "",
  "Read more on [the intranet](https://intranet.acme.com/news) or at [Microsoft](https://www.microsoft.com/).",
].join("\n");

function memoryKv() {
  const m = new Map<string, unknown>();
  const kv: CampaignKv = { get: async <T>(k: string) => m.get(k) as T | undefined, set: async (k, v) => void m.set(k, structuredClone(v)) };
  return { kv, m };
}
const id = (k: string) => k;

test("campaign keys: sender, sender domain, suspicious link sites and a distinctive subject", () => {
  const keys = campaignKeys(extractFeatures({ text: phish(1) }, OPTS));
  assert.ok(keys.includes("from:noreply1@micros0ft-365-support.com"));
  assert.ok(keys.includes("domain:micros0ft-365-support.com"));
  assert.ok(keys.includes("site:micros0ft-365-support.com"));
  assert.ok(keys.includes("subject:action required your mailbox password expires today"));
});

test("campaign keys skip internal senders, internal links and unflagged links to real sites", () => {
  assert.deepEqual(campaignKeys(extractFeatures({ text: NEWSLETTER }, OPTS)), []);
});

test("free-mail senders group by address, never by the whole free-mail domain", () => {
  const keys = campaignKeys(extractFeatures({ text: 'From: "CEO" <ceo.private@gmail.com>\n\nBuy gift cards today.' }, OPTS));
  assert.ok(keys.includes("from:ceo.private@gmail.com"));
  assert.ok(!keys.some((k) => k.startsWith("domain:gmail")));
});

test("subjects are normalized: reply prefixes, numbers and punctuation", () => {
  assert.equal(normalizeSubject("RE: Fwd: Invoice #4471 overdue!!"), "invoice # overdue");
});

test("matching reports join the first one's campaign; joining is idempotent", async () => {
  const { kv } = memoryKv();
  const t = (s: string) => new Date(`2026-12-13T10:00:0${s}Z`);
  const k1 = campaignKeys(extractFeatures({ text: phish(1) }, OPTS));
  const k2 = campaignKeys(extractFeatures({ text: phish(2) }, OPTS));
  const c1 = await joinCampaign(kv, id, "SEC-1", k1, t("0"));
  const c2 = await joinCampaign(kv, id, "SEC-2", k2, t("1"));
  const again = await joinCampaign(kv, id, "SEC-2", k2, t("2"));
  assert.equal(c1?.primaryKey, "SEC-1");
  assert.equal(c2?.primaryKey, "SEC-1");
  assert.deepEqual(again?.members, ["SEC-1", "SEC-2"]);
});

test("unrelated reports start separate campaigns, and nothing to match on means no campaign", async () => {
  const { kv } = memoryKv();
  await joinCampaign(kv, id, "SEC-1", ["from:a@evil.example"], new Date());
  const other = await joinCampaign(kv, id, "SEC-2", ["from:b@other.example"], new Date());
  assert.equal(other?.primaryKey, "SEC-2");
  assert.equal(await joinCampaign(kv, id, "SEC-3", [], new Date()), null);
});

test("an expired campaign frees its keys", async () => {
  const { kv, m } = memoryKv();
  await joinCampaign(kv, id, "SEC-1", ["from:a@evil.example"], new Date());
  m.delete("campaign:SEC-1"); // TTL ran out
  const c = await joinCampaign(kv, id, "SEC-9", ["from:a@evil.example"], new Date());
  assert.equal(c?.primaryKey, "SEC-9");
});

// ---------------------------------------------------------------- write-back with campaigns

const doc = (text: string) => ({ type: "doc", version: 1, content: text.split("\n").map((t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] })) });

function setup(config: Record<string, unknown> = {}) {
  const issues = new Map<string, IssueSnapshot>();
  const calls: { op: string; args: unknown[] }[] = [];
  const rec = (op: string) => async (...args: unknown[]) => void calls.push({ op, args });
  const jira: JiraClient = {
    getIssue: async (k) => issues.get(k) ?? null,
    addInternalComment: rec("addInternalComment"),
    updateLabels: rec("updateLabels"),
    setPriority: rec("setPriority"),
    addPublicComment: rec("addPublicComment"),
    linkDuplicate: rec("linkDuplicate"),
    resolve: async (...args) => (calls.push({ op: "resolve", args }), true),
  };
  const claims = new Set<string>();
  const records: TriageRecord[] = [];
  const store: TriageStore = {
    claim: async (k) => (claims.has(k) ? false : (claims.add(k), true)),
    release: async (k) => void claims.delete(k),
    save: async (r) => void records.push(r),
  };
  const { kv } = memoryKv();
  const campaigns: CampaignStore = { join: (k, keys, now) => joinCampaign(kv, id, k, keys, now) };
  const add = (key: string, text: string) => issues.set(key, { key, summary: "Suspicious email", description: doc(text), projectKey: "SEC", projectTypeKey: "service_desk", requestTypeName: "Report a suspicious email", labels: [] });
  const run = (key: string) => processReport(key, { jira, store, campaigns, config: { orgDomains: ["acme.com"], projectKeys: [], ...config } });
  return { add, run, calls, records };
}

test("a second report of the same email is linked to the first, which gets a note", async () => {
  const h = setup();
  h.add("SEC-1", phish(1));
  h.add("SEC-2", phish(2));
  await h.run("SEC-1");
  assert.equal(h.calls.filter((c) => c.op === "linkDuplicate").length, 0);
  await h.run("SEC-2");
  const link = h.calls.find((c) => c.op === "linkDuplicate");
  assert.deepEqual(link?.args, ["SEC-2", "SEC-1"]);
  const note = h.calls.filter((c) => c.op === "addInternalComment").find((c) => c.args[0] === "SEC-1" && /another report/.test(JSON.stringify(c.args[1])));
  assert.match(JSON.stringify(note?.args[1]), /SEC-2.*2 reports so far/);
  const comment2 = h.calls.find((c) => c.op === "addInternalComment" && c.args[0] === "SEC-2");
  assert.match(JSON.stringify(comment2?.args[1]), /2 matching reports so far/);
  assert.equal(h.records[1].campaignId, "SEC-1");
  assert.equal(h.calls.filter((c) => c.op === "resolve").length, 0, "auto-resolve is off by default");
});

test("with auto-resolve on, the duplicate is resolved; the reporter is told it's being handled together", async () => {
  const h = setup({ autoResolveDuplicates: true });
  h.add("SEC-1", phish(1));
  h.add("SEC-2", phish(2));
  await h.run("SEC-1");
  await h.run("SEC-2");
  assert.deepEqual(h.calls.filter((c) => c.op === "resolve").map((c) => c.args[0]), ["SEC-2"]);
  const reply = h.calls.find((c) => c.op === "addPublicComment" && c.args[0] === "SEC-2");
  assert.match(JSON.stringify(reply?.args[1]), /Other people reported the same email/);
});

test("benign reports are never grouped, and the reporter reply can be switched off", async () => {
  const h = setup({ reporterReply: false });
  h.add("SEC-1", NEWSLETTER);
  h.add("SEC-2", NEWSLETTER);
  await h.run("SEC-1");
  await h.run("SEC-2");
  assert.equal(h.records[1].campaignId, undefined);
  assert.deepEqual(h.calls.filter((c) => ["linkDuplicate", "addPublicComment"].includes(c.op)), []);
});

test("reporter replies are plain language, with no links or evidence", () => {
  for (const v of ["phishing", "suspicious", "safe"] as const) {
    const s = JSON.stringify(buildReporterReply(v));
    assert.doesNotMatch(s, /https?:|hxxp|"link"|inlineCard/);
    assert.match(s, /Thanks for reporting this/);
  }
});

test("portal view: pending until triaged, then plain language with the campaign count", async () => {
  const { portalView } = await import("../src/portal-view.ts");
  assert.equal(portalView(null, null).pending, true);
  const rec = { issueKey: "SEC-2", verdict: "phishing", confidence: 0.9, score: 14, reasons: [], escalated: false, modelUsed: false, at: "" } as const;
  const camp = { id: "SEC-1", primaryKey: "SEC-1", members: ["SEC-1", "SEC-2", "SEC-3"], keys: [], firstSeen: "", lastSeen: "" };
  const v = portalView({ ...rec, reasons: [] }, camp);
  assert.equal(v.appearance, "error");
  assert.equal(v.othersReported, 2);
  assert.equal(v.pending, false);
  assert.doesNotMatch(JSON.stringify(v), /https?:|hxxp|score|model/i);
});
