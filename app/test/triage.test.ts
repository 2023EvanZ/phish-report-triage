import { test } from "node:test";
import assert from "node:assert/strict";
import { combine, OVERRULED_SAFE, shouldEscalate } from "../src/core/policy.ts";
import { redactReport } from "../src/core/redact.ts";
import { rulesVerdict } from "../src/core/rules.ts";
import { extractFeatures } from "../src/core/features.ts";
import { triageWithRules } from "../src/core/index.ts";
import type { TriageResult } from "../src/core/types.ts";

const ORG = { orgDomains: ["acme.com"] };

const CREDENTIAL_PHISH = [
  'From: "Microsoft 365 Admin" <alerts@micros0ft-365-support.com>',
  "Reply-To: helpdesk@protonmail.com",
  "Subject: Final notice: your password expires today",
  "Authentication-Results: mx.acme.com; spf=fail; dkim=none; dmarc=fail",
  "",
  "Dear Jane Doe, your password will expire within 24 hours.",
  'Confirm your password to keep access: <a href="http://193.42.11.8/owa/login.php?u=jane@acme.com">https://outlook.office.com/owa</a>',
  "Attachment: Password_Reset_Form.html",
].join("\n");

const GIFT_CARD_BEC = [
  "From: Dana Whitfield <dana.whitfield.ceo@gmail.com>",
  "Subject: quick favor",
  "",
  "Hi, are you available? I need you to buy 5 Apple gift cards for a client today. Keep this between us.",
].join("\n");

const BENIGN_INTERNAL = [
  "From: IT Service Desk <servicedesk@acme.com>",
  "Subject: Scheduled maintenance Saturday",
  "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
  "",
  "VPN will be unavailable Saturday 2-4am. Details: https://intranet.acme.com/it/maintenance",
].join("\n");

const NEWSLETTER = [
  "From: GitHub <noreply@github.com>",
  "Subject: Your weekly digest",
  "Authentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass",
  "",
  "Here's what happened in your repositories this week: https://github.com/notifications",
].join("\n");

test("a classic credential phish scores far above the phishing threshold, with clear reasons", () => {
  const f = extractFeatures({ text: CREDENTIAL_PHISH }, ORG);
  for (const r of ["sender-lookalike", "display-name-spoof", "reply-to-mismatch", "auth-fail", "link-text-mismatch", "risky-link", "credential-request", "risky-attachment"]) {
    assert.ok(f.reasons.includes(r as never), `missing ${r}: ${f.reasons.join(", ")}`);
  }
  const v = rulesVerdict(f);
  assert.equal(v.verdict, "phishing");
  assert.equal(v.reasons.length, 3);
  assert.deepEqual(shouldEscalate(f), { escalate: false, reason: "confident-phishing" });
});

test("gift-card CEO fraud has no links but is caught by display name, brand and payment pressure", () => {
  const { features, rules, escalation } = triageWithRules({ text: GIFT_CARD_BEC }, ORG);
  assert.ok(features.reasons.includes("payment-pressure"));
  assert.ok(features.freeMailSender);
  assert.notEqual(rules.verdict, "safe");
  assert.equal(escalation.escalate, true);
});

test("internal IT notice from the org's own domain with DMARC pass is safe", () => {
  const f = extractFeatures({ text: BENIGN_INTERNAL }, ORG);
  assert.ok(f.internalSender);
  assert.deepEqual(f.displayNameClaims, [], "an internal 'IT Service Desk' sender is not a spoof");
  assert.equal(f.links[0].internal, true);
  assert.equal(rulesVerdict(f).verdict, "safe");
  assert.equal(f.score, 0);
});

test("a real brand email from the brand's own domain is safe and has nothing to escalate on but its link", () => {
  const f = extractFeatures({ text: NEWSLETTER }, ORG);
  assert.equal(f.score, 0);
  assert.deepEqual(f.text.brandMismatch, []);
  assert.equal(rulesVerdict(f).verdict, "safe");
  assert.equal(shouldEscalate(f).reason, "grey-zone", "external links still get a model look");
});

test("an empty report has no signals and doesn't call the model", () => {
  const f = extractFeatures({ summary: "Is this phishing?", text: "I got a weird call, nothing to paste." }, ORG);
  assert.deepEqual(shouldEscalate(f), { escalate: false, reason: "no-signals" });
});

test("combine: the model can't clear a report the rules call phishing (prompt-injection guard)", () => {
  const f = extractFeatures({ text: CREDENTIAL_PHISH }, ORG);
  const rules = rulesVerdict(f);
  const model: TriageResult = { verdict: "safe", confidence: 0.95, reasons: ["Looks like a routine notice"], source: "model" };
  const out = combine(f, rules, model);
  assert.equal(out.verdict, "suspicious");
  assert.equal(out.reasons[0], OVERRULED_SAFE);

  const grey = extractFeatures({ text: GIFT_CARD_BEC }, ORG);
  const phish: TriageResult = { verdict: "phishing", confidence: 0.9, reasons: ["CEO gift-card scam"], source: "model" };
  assert.deepEqual(combine(grey, rulesVerdict(grey), phish), phish);
  assert.deepEqual(combine(grey, rulesVerdict(grey), null), rulesVerdict(grey));
});

test("redactReport removes the people and keeps the evidence", () => {
  const f = extractFeatures({ text: CREDENTIAL_PHISH }, ORG);
  const r = redactReport(f);
  const sent = JSON.stringify(r);
  assert.doesNotMatch(sent, /jane@acme\.com|Jane Doe|alerts@/);
  assert.equal(r.from?.address, "[user]@micros0ft-365-support.com");
  assert.equal(r.links[0].href, "http://193.42.11.8/owa/login.php?[redacted]");
  assert.equal(r.links[0].text, "https://outlook.office.com/owa");
  assert.deepEqual(r.reasons, f.reasons);
  assert.equal(f.from?.address, "alerts@micros0ft-365-support.com", "input is not modified");
});
