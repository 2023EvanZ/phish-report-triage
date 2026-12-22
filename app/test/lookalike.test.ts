import { test } from "node:test";
import assert from "node:assert/strict";
import { adfToText } from "../src/adf.ts";
import { campaignKeys } from "../src/core/campaign.ts";
import { extractLinks, parseMailbox } from "../src/core/report.ts";
import { triageWithRules } from "../src/core/index.ts";
import { indicators } from "../src/insights.ts";

const reasonsFor = (domain: string, orgDomains: string[]) =>
  triageWithRules({ summary: "Benefits form", text: `From: "Pat Lee" <pat@${domain}>\nSubject: Benefits form\n\nPlease review the attached benefits summary for next year.` }, { orgDomains }).features.reasons;

test("character-swap lookalikes of the org's own domain are flagged", () => {
  for (const [fake, real] of [
    ["acme-c0rp.com", "acme-corp.com"], ["acme-c0rp.com", "acme.com"], ["acrne.com", "acme.com"], ["g1obex.com", "globex.com"],
    ["in1tech.com", "initech.com"], ["northvvind.com", "northwind.com"], ["acm3.com", "acme.com"], ["5tarkind.com", "starkind.com"],
  ]) assert.ok(reasonsFor(fake, [real]).includes("org-lookalike"), `${fake} for ${real}`);
});

test("the org's own and unrelated domains are not lookalikes", () => {
  for (const [host, real] of [
    ["acme-corp.com", "acme-corp.com"], ["mail.acme.com", "acme.com"], ["northern.com", "acme.com"], ["contoso.com", "acme-corp.com"], ["modem.com", "modern.com"],
  ]) assert.ok(!reasonsFor(host, [real]).includes("org-lookalike"), `${host} for ${real}`);
});

const link = (text: string, href: string) => ({ type: "text", text, marks: [{ type: "link", attrs: { href } }] });
const t = (text: string) => ({ type: "text", text });
const doc = (...lines: object[][]) => ({ type: "doc", content: lines.map((content) => ({ type: "paragraph", content })) });

test("hostnames Jira links inside mail-server headers aren't counted as links", () => {
  const text = adfToText(doc(
    [t('From: "Microsoft 365 Admin" <no-reply@micros0ft-securemail.com>')],
    [t("Authentication-Results: "), link("mx.example.com", "http://mx.example.com"), t("; spf=fail "), link("smtp.mailfrom=micros0ft-securemail.com", "http://smtp.mailfrom=micros0ft-securemail.com"), t("; dkim=none; dmarc=fail")],
    [t("Confirm your password here: "), link("Keep current password", "https://login-micros0ft-securemail.com/owa/")],
  ));
  assert.deepEqual(extractLinks(text), [{ href: "https://login-micros0ft-securemail.com/owa/", text: "Keep current password" }]);
  const { features, rules } = triageWithRules({ summary: "", text }, { orgDomains: [] });
  assert.equal(rules.verdict, "phishing");
  assert.equal(features.auth.dmarc, "fail");
  assert.deepEqual(campaignKeys(features).filter((k) => k.startsWith("site:")), ["site:login-micros0ft-securemail.com"]);
});

// The description of a real report raised in the portal's rich-text editor (demo site, Dec 21).
const PORTAL_PASTE = (address: string) => doc([
  t('From: "Microsoft 365 Admin" '), link(address, `mailto:${address}`), { type: "hardBreak" },
  t("Subject: Your password expires today"), { type: "hardBreak" },
  t("Authentication-Results: "), link("mx.example.com", "http://mx.example.com"), t("; spf=fail "),
  link(`smtp.mailfrom=${address.split("@")[1]}`, `http://smtp.mailfrom=${address.split("@")[1]}`), t("; dkim=none; dmarc=fail"),
], [t("Dear user, your Office 365 password will expire within 24 hours."), { type: "hardBreak" }, t("Confirm your password here: "), link("Keep current password", "https://login-micros0ft-securemail.com/owa/")]);

test("the sender is read when Jira turned the address into a mailto link", () => {
  const { features } = triageWithRules({ summary: "Test", text: adfToText(PORTAL_PASTE("no-reply@micros0ft-securemail.com")) }, { orgDomains: ["acme.com"] });
  assert.deepEqual(features.from, { address: "no-reply@micros0ft-securemail.com", displayName: "Microsoft 365 Admin", domain: "micros0ft-securemail.com" });
  for (const r of ["sender-lookalike", "display-name-spoof", "auth-fail", "risky-link"] as const) assert.ok(features.reasons.includes(r), r);
  assert.ok(!features.reasons.includes("link-text-mismatch"));
  const org = triageWithRules({ summary: "Test", text: adfToText(PORTAL_PASTE("hr@acme-c0rp.com")) }, { orgDomains: ["acme-corp.com"] });
  assert.ok(org.features.reasons.includes("org-lookalike"));
});

test("sender variants: brackets kept around the link, brackets dropped, a named mailto link", () => {
  const from = (...n: object[]) => triageWithRules({ summary: "", text: adfToText(doc(n)) }, { orgDomains: [] }).features.from;
  const want = { address: "a@evil.example", displayName: "Help Desk", domain: "evil.example" };
  assert.deepEqual(from(t("From: Help Desk <"), link("a@evil.example", "mailto:a@evil.example"), t(">")), want);
  assert.deepEqual(from(t("From: "), link("Help Desk", "mailto:a@evil.example")), want);
  assert.deepEqual(parseMailbox('"Help Desk" a@evil.example'), want);
  assert.equal(parseMailbox("ceo@acme.com a@evil.example")?.domain, "evil.example");
  assert.equal(parseMailbox("write to us"), null);
});

test("a real link can't hide on a header-looking line, and body autolinks still count", () => {
  assert.equal(extractLinks("Received: [your invoice](https://evil.example/x)").length, 1);
  assert.equal(extractLinks("Received: https://evil.example/x").length, 1);
  assert.equal(extractLinks("Go to [evil.example](http://evil.example) now").length, 1);
});

test("older campaigns don't show header fragments as link sites", () => {
  assert.deepEqual(indicators(["site:mailfrom=evil.example", "site:evil.example"]).linkSites, ["evil[.]example"]);
});
