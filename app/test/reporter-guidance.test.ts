import { test } from "node:test";
import assert from "node:assert/strict";
import { guidanceFor, INTERACTIONS, isInteraction, NOT_SENT_NOTE } from "../src/reporter-guidance.ts";
import { portalView } from "../src/portal-view.ts";
import type { TriageRecord } from "../src/writeback.ts";

test("every choice has guidance; the risky ones are urgent and the harmless ones aren't", () => {
  assert.equal(INTERACTIONS.length, 5);
  const urgent = INTERACTIONS.filter((i) => guidanceFor(i.value).urgent).map((i) => i.value);
  assert.deepEqual(urgent, ["entered", "opened", "replied"]);
  assert.equal(guidanceFor("nothing").commentText, undefined);
});

test("clicking alone is never described as being hacked", () => {
  const text = guidanceFor("clicked").steps.join(" ") + guidanceFor("clicked").commentText;
  assert.match(text, /usually isn't enough to do harm/);
  assert.doesNotMatch(text, /hacked|compromised|infected/i);
});

test("no guidance or comment text asks for a password or code", () => {
  for (const { value } of INTERACTIONS) {
    const g = guidanceFor(value);
    for (const s of [...g.steps, g.note ?? "", g.commentText ?? ""]) {
      assert.doesNotMatch(s, /(enter|type|paste|share|give|send) (us |the help desk )?your (password|code)/i);
      assert.doesNotMatch(s, /password:\s*\[/i);
    }
  }
  for (const v of ["entered", "replied"] as const) assert.match(guidanceFor(v).note ?? "", /Never put a password or code in a comment/);
});

test("a password change goes through the real site, never the email's link", () => {
  assert.match(guidanceFor("entered").steps[0], /type its address yourself rather than using the email's link/);
});

test("the panel says plainly that the choice isn't sent", () => {
  assert.match(NOT_SENT_NOTE, /isn't sent anywhere/);
  assert.equal(isInteraction("clicked"), true);
  assert.equal(isInteraction("rm -rf"), false);
});

const rec = (verdict: TriageRecord["verdict"], over: Partial<TriageRecord> = {}): TriageRecord => ({
  issueKey: "S-1", verdict, confidence: 0.9, score: 9, reasons: ["credential-request"], escalated: false, modelUsed: false, at: "t", ...over,
});

test("the choices show on flagged reports only", () => {
  assert.equal(portalView(rec("phishing"), null).askInteraction, true);
  assert.equal(portalView(rec("suspicious"), null).askInteraction, true);
  assert.equal(portalView(rec("suspicious", { reasons: ["too-little-content"] }), null).askInteraction, true);
  assert.equal(portalView(rec("safe"), null).askInteraction, false);
  assert.equal(portalView(rec("safe", { review: { automaticVerdict: "phishing", at: "t" } }), null).askInteraction, false);
  assert.equal(portalView(null, null).askInteraction, undefined);
});
