import { test } from "node:test";
import assert from "node:assert/strict";
import { triageWithRules } from "../src/core/index.ts";
import { buildReporterReply, shouldSetPriority } from "../src/present.ts";
import { portalView } from "../src/portal-view.ts";
import { DEV_CASES } from "../eval/cases/dev.ts";
import { HELDOUT1_CASES } from "../eval/cases/heldout.ts";
import { HELDOUT2_CASES } from "../eval/cases/heldout2.ts";

const OPTS = { orgDomains: ["acme.com"] };

test("priority is only ever raised", () => {
  assert.equal(shouldSetPriority(null, "High"), true);
  assert.equal(shouldSetPriority("Medium", "High"), true);
  assert.equal(shouldSetPriority("Low", "Medium"), true);
  assert.equal(shouldSetPriority("Critical", "High"), false);
  assert.equal(shouldSetPriority("Highest", "Medium"), false);
  assert.equal(shouldSetPriority("High", "High"), false);
  assert.equal(shouldSetPriority("High", "Medium"), false);
  assert.equal(shouldSetPriority("Sev-0 (custom)", "High"), false, "unknown schemes are left alone");
});

test("an empty or content-free report needs a person, not a green 'safe'", () => {
  for (const text of ["", "   ", "see attached", "Is this phishing?", "Got this, please check"]) {
    const r = triageWithRules({ summary: "Suspicious email", text }, OPTS);
    assert.equal(r.rules.verdict, "suspicious", JSON.stringify(text));
    assert.ok(r.features.reasons.includes("too-little-content"));
  }
});

test("a real pasted email never trips the too-little-content rule", () => {
  const all = [...DEV_CASES, ...HELDOUT1_CASES, ...HELDOUT2_CASES];
  const hits = all.filter((c) => triageWithRules(c.input, OPTS).features.reasons.includes("too-little-content")).map((c) => c.id);
  assert.deepEqual(hits, []);
});

test("a short email that still names its sender is judged on that, not flagged as empty", () => {
  const r = triageWithRules({ text: "From: Bob <bob@acme.com>\n\nLunch?" }, OPTS);
  assert.ok(!r.features.reasons.includes("too-little-content"));
});

test("an empty report asks the reporter for the email instead of warning about links nobody saw", () => {
  const reply = JSON.stringify(buildReporterReply("suspicious", { needsContent: true }));
  assert.match(reply, /couldn't see the email/);
  const view = portalView({ issueKey: "SEC-1", verdict: "suspicious", confidence: 0.5, score: 4, reasons: ["too-little-content"], escalated: false, modelUsed: false, at: "2026-12-19T00:00:00Z" }, null);
  assert.equal(view.title, "We couldn't see the email");
});
