import { test } from "node:test";
import assert from "node:assert/strict";
import { extractLinks, parseMailbox, parseReport } from "../src/core/report.ts";

test("parseMailbox reads display names, angle addresses and bare addresses", () => {
  assert.deepEqual(parseMailbox('"PayPal Service" <Security@PayPa1-Alerts.com>'), {
    address: "security@paypa1-alerts.com", displayName: "PayPal Service", domain: "paypa1-alerts.com",
  });
  assert.deepEqual(parseMailbox("IT Help Desk <helpdesk@gmail.com>"), {
    address: "helpdesk@gmail.com", displayName: "IT Help Desk", domain: "gmail.com",
  });
  assert.equal(parseMailbox("jane@acme.com")?.domain, "acme.com");
  assert.equal(parseMailbox("not an address"), null);
  assert.equal(parseMailbox(undefined), null);
});

test("parseReport reads headers, folded lines and authentication results", () => {
  const r = parseReport({
    text: [
      "From: Microsoft 365 <no-reply@m365-account-verify.com>",
      "Reply-To: billing@collect-desk.ru",
      "Subject: Action required: mailbox storage full",
      "Authentication-Results: mx.acme.com; spf=softfail smtp.mailfrom=m365-account-verify.com;",
      " dkim=none; dmarc=fail header.from=m365-account-verify.com",
      "",
      "Dear Jane, your mailbox is almost full. Sign in to keep your messages.",
    ].join("\n"),
  });
  assert.equal(r.from?.domain, "m365-account-verify.com");
  assert.equal(r.replyTo?.domain, "collect-desk.ru");
  assert.equal(r.subject, "Action required: mailbox storage full");
  assert.deepEqual(r.auth, { spf: "softfail", dkim: "none", dmarc: "fail" });
  assert.match(r.body, /mailbox is almost full/);
  assert.doesNotMatch(r.body, /Reply-To/);
});

test("structured request fields win over pasted headers; summary is the subject fallback", () => {
  const r = parseReport({ summary: "Weird email", sender: "ceo@acme-corp.co", text: "From: someone@else.com\n\nhi" });
  assert.equal(r.from?.address, "ceo@acme-corp.co");
  assert.equal(r.subject, "Weird email");
});

test("extractLinks keeps the visible text for HTML, Markdown and angle-bracket links", () => {
  const links = extractLinks(
    [
      '<a href="https://evil.example/login">https://www.paypal.com/signin</a>',
      "[Review invoice](https://docs-share.example/inv?id=1)",
      "Verify now <https://bit.ly/3xYz>",
      "Plain https://acme.com/policy.",
    ].join("\n"),
  );
  assert.deepEqual(links, [
    { href: "https://evil.example/login", text: "https://www.paypal.com/signin" },
    { href: "https://docs-share.example/inv?id=1", text: "Review invoice" },
    { href: "https://bit.ly/3xYz", text: "Verify now" },
    { href: "https://acme.com/policy", text: "" },
  ]);
});

test("attachments are read from attachment lines, not from links", () => {
  const r = parseReport({
    text: "Please see attached.\nAttachment: Remittance_Advice_8812.html\nhttps://acme.com/report.pdf\nAttachments: invoice.pdf, scan.iso",
  });
  assert.deepEqual(r.attachments, ["Remittance_Advice_8812.html", "invoice.pdf", "scan.iso"]);
});

test("angle-bracket links keep a URL shown as their text, minus any 'Label:' prefix", () => {
  assert.deepEqual(extractLinks("https://www.paypal.com <https://paypa1.co/login>"), [
    { href: "https://paypa1.co/login", text: "https://www.paypal.com" },
  ]);
  assert.deepEqual(extractLinks("Action: Verify now <https://evil.example/v>"), [
    { href: "https://evil.example/v", text: "Verify now" },
  ]);
});
