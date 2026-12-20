import { test } from "node:test";
import assert from "node:assert/strict";
import { adfToText } from "../src/adf.ts";
import { extractLinks } from "../src/core/report.ts";

test("adfToText flattens paragraphs and keeps link text next to the real target", () => {
  const doc = {
    type: "doc",
    version: 1,
    content: [
      { type: "paragraph", content: [{ type: "text", text: "From: PayPal <alerts@paypa1.co>" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Click " },
          { type: "text", text: "https://www.paypal.com", marks: [{ type: "link", attrs: { href: "https://paypa1.co/login" } }] },
          { type: "hardBreak" },
          { type: "inlineCard", attrs: { url: "https://bit.ly/abc" } },
        ],
      },
    ],
  };
  const text = adfToText(doc);
  assert.match(text, /^From: PayPal <alerts@paypa1\.co>\n/);
  const links = extractLinks(text);
  assert.deepEqual(links[0], { href: "https://paypa1.co/login", text: "https://www.paypal.com" });
  assert.ok(links.some((l) => l.href === "https://bit.ly/abc"));
});

test("adfToText accepts plain strings and empty values", () => {
  assert.equal(adfToText("hello"), "hello");
  assert.equal(adfToText(null), "");
  assert.equal(adfToText(undefined), "");
});
