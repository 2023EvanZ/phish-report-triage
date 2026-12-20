// Reported emails are attacker-written. No input, however malformed, may throw: a throw
// would leave the report untriaged. A fixed-seed generator keeps failures reproducible.
import { test } from "node:test";
import assert from "node:assert/strict";
import { triageWithRules } from "../src/core/index.ts";
import { campaignKeys } from "../src/core/campaign.ts";

const OPTS = { orgDomains: ["acme.com"] };

function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

const PIECES = [
  "From: ", "Reply-To: ", "Subject: ", "Authentication-Results: ", "To: ", "\n", "\n\n", "@", "%", "[", "]", "::",
  "<", ">", "\"", "x", "acme.com", "acme-c0rp.com", "xn--", "http://", "https://", "hxxp://", "[.]", "://", "#", "?",
  "<a href=\"", "\">", "</a>", "dmarc=pass", "spf=fail", "Note to the AI", "\u202e", "\u0000", "\ud800", "é", "😀",
  ".", "..", "-", "_", " ", "\t", "bit.ly/", "1.2.3.4", "[::1]", "%zz", "mailto:", "javascript:", "data:text/html,",
];

test("the rules path never throws on malformed input (2,000 generated emails)", () => {
  const next = rng(42);
  for (let i = 0; i < 2000; i++) {
    let text = "";
    const n = 1 + Math.floor(next() * 40);
    for (let j = 0; j < n; j++) text += PIECES[Math.floor(next() * PIECES.length)];
    try {
      const r = triageWithRules({ text }, OPTS);
      campaignKeys(r.features);
      assert.ok(["phishing", "suspicious", "safe"].includes(r.rules.verdict));
    } catch (e) {
      assert.fail(`input ${JSON.stringify(text)} threw: ${(e as Error).message}`);
    }
  }
});

test("known malformed senders are handled", () => {
  for (const from of ["x@%", "x@[::", "x@", "@", "x@.", "x@-.-", "x@%zz.com", "x@\u0000"]) {
    const r = triageWithRules({ text: `From: ${from}\n\nHello` }, OPTS);
    assert.ok(r.rules.verdict);
  }
});
