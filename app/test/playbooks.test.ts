import { test } from "node:test";
import assert from "node:assert/strict";
import { playbookFor, scenariosFor } from "../src/playbooks.ts";
import { checkEmail } from "../src/check-email.ts";
import { buildComment } from "../src/present.ts";
import { triageWithRules } from "../src/core/index.ts";
import { reportTriage, type InsightsSource } from "../src/insights.ts";

test("scenarios come from the reasons the rules already found", () => {
  assert.deepEqual(scenariosFor(["credential-request", "urgency-language"]), ["credentials"]);
  assert.deepEqual(scenariosFor(["payment-pressure", "credential-request", "risky-attachment"]), ["payment", "credentials", "attachment"]);
  assert.deepEqual(scenariosFor(["urgency-language"]), []);
});

test("a password lure and a bank-detail change get different responses", () => {
  const lure = playbookFor("phishing", ["credential-request"]).steps.join(" ");
  const bec = playbookFor("phishing", ["payment-pressure"]).steps.join(" ");
  assert.match(lure, /If anyone entered a password/);
  assert.doesNotMatch(lure, /payroll/);
  assert.match(bec, /by phone, on a number you already have/);
  assert.doesNotMatch(bec, /reset it/);
});

test("combined signals keep every scenario's step, most urgent first", () => {
  const pb = playbookFor("phishing", ["risky-attachment", "credential-request", "payment-pressure"]);
  assert.deepEqual(pb.scenarios.map((s) => s.id), ["payment", "credentials", "attachment"]);
  const i = (re: RegExp) => pb.steps.findIndex((s) => re.test(s));
  assert.ok(i(/payroll/) < i(/password/) && i(/password/) < i(/attachment/));
});

test("steps never claim a compromise happened: they are conditional", () => {
  for (const s of playbookFor("phishing", ["credential-request", "risky-attachment", "callback-scam"]).steps) {
    if (/reset|scan|compromised/.test(s)) assert.match(s, /\bIf (anyone|someone)\b/);
  }
});

test("no email pasted: the only step is to get it", () => {
  const pb = playbookFor("suspicious", ["too-little-content"]);
  assert.equal(pb.steps.length, 1);
  assert.match(pb.steps[0], /paste the email/);
});

test("safe stays simple; a flagged email with no specific scenario gets the generic follow-up", () => {
  assert.deepEqual(playbookFor("safe", ["credential-request"]), { scenarios: [], steps: ["Confirm with a quick look, then resolve and thank the reporter."] });
  assert.match(playbookFor("phishing", ["sender-lookalike"]).steps.at(-1)!, /Ask the reporter whether they clicked/);
  assert.match(playbookFor("suspicious", ["odd-link"]).steps.at(-1)!, /change the verdict in the Phish check panel/);
});

const BEC = [
  'From: "Dana Whitfield (CEO)" <dana.whitfield.ceo@gmail.com>',
  "Subject: Urgent wire before end of day",
  "",
  "I need you to process an urgent wire transfer of $48,500 to a new vendor today. Change the bank details to the account below and keep this confidential until it's done.",
].join("\n");

test("the ticket comment, check-email and Rovo all carry the matched steps", async () => {
  const { features, rules } = triageWithRules({ text: BEC }, { orgDomains: ["acme.com"] });
  const adf = JSON.stringify(buildComment(rules, features, { escalation: { escalate: false, reason: "confident-phishing" } as never, modelUsed: false }));
  assert.match(adf, /Looks like: /);
  assert.match(adf, /Payment or bank-detail fraud/);
  assert.match(adf, /payroll or finance/);

  const checked = checkEmail(BEC, { orgDomains: ["acme.com"] });
  assert.ok(checked.ok);
  assert.ok(checked.value.looksLike.includes("Payment or bank-detail fraud"));

  const src: InsightsSource = {
    listCampaigns: async () => ({ campaigns: [], truncated: false }),
    getRecord: async () => ({ issueKey: "SEC-1", verdict: rules.verdict, confidence: 0.9, score: features.score, reasons: features.reasons, escalated: false, modelUsed: false, at: "t" }),
    getCampaign: async () => null,
  };
  const out = await reportTriage(src, async (k) => new Set(k), "SEC-1");
  assert.ok(out.found);
  assert.ok(out.value.scenarios.includes("Payment or bank-detail fraud"));
  assert.ok(out.value.nextSteps.some((s) => /payroll/.test(s)));
});
