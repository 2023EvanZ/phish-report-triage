// Guards the development eval set: rule changes must keep every dev phishing case flagged
// and every dev benign case safe. Held-out set 2 is deliberately NOT asserted here, so it
// stays a measurement, not a target.
import { test } from "node:test";
import assert from "node:assert/strict";
import { triageWithRules } from "../src/core/index.ts";
import { ORG_DOMAINS } from "../eval/case.ts";
import { DEV_CASES } from "../eval/cases/dev.ts";
import { HELDOUT1_CASES } from "../eval/cases/heldout.ts";

for (const c of [...DEV_CASES, ...HELDOUT1_CASES]) {
  test(`eval ${c.id} (${c.label})`, () => {
    const { rules } = triageWithRules(c.input, { orgDomains: ORG_DOMAINS });
    if (c.label === "phishing") assert.notEqual(rules.verdict, "safe", `${c.id} should be flagged`);
    else assert.equal(rules.verdict, "safe", `${c.id} should be safe`);
  });
}
