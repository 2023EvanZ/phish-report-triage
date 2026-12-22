// Emails and events as they really arrive: mangled pastes, rewritten links, other languages,
// shared domains, ordinary mail that must stay safe, and writes that fail halfway.
import { test } from "node:test";
import assert from "node:assert/strict";
import { adfToText } from "../src/adf.ts";
import { campaignKeys } from "../src/core/campaign.ts";
import { triageWithRules } from "../src/core/index.ts";
import { parseReport } from "../src/core/report.ts";
import { registrableDomain } from "../src/core/vendor/domains.ts";
import { JiraError, type IssueSnapshot, type JiraClient } from "../src/jira.ts";
import { playbookFor } from "../src/playbooks.ts";
import { buildComment } from "../src/present.ts";
import { memoryTriageStore } from "../src/memory-store.ts";
import { validateSettings } from "../src/settings-core.ts";
import { processReport, type CampaignStore } from "../src/writeback.ts";

const ORG = { orgDomains: ["acme.com"] };
const check = (text: string, summary = "Is this real?") => triageWithRules({ summary, text }, ORG);
const verdict = (text: string, summary?: string) => check(text, summary).rules.verdict;
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const t = (text: string, href?: string, extra: { type: string }[] = []) => ({ type: "text", text, marks: [...(href ? [{ type: "link", attrs: { href } }] : []), ...extra] });
const adf = (...content: unknown[]) => adfToText({ type: "doc", version: 1, content });

// ------------------------------------------------ how pastes get mangled

test("a header table keeps the sender next to its label", () => {
  const cell = (s: string) => ({ type: "tableCell", content: [p(t(s))] });
  const row = (a: string, b: string) => ({ type: "tableRow", content: [cell(a), cell(b)] });
  const text = adf({ type: "table", content: [row("From:", "Payroll <alice@gmail.com>"), row("Subject:", "Your salary")] }, p(t("Please send your password.")));
  assert.equal(parseReport({ text }).from?.address, "alice@gmail.com");
  assert.equal(parseReport({ text }).subject, "Your salary");
  assert.notEqual(verdict(text), "safe");
});

test("an email laid out in a one-cell table still reads line by line", () => {
  const text = adf({ type: "table", content: [{ type: "tableRow", content: [{ type: "tableCell", content: [p(t("From: Payroll <alice@gmail.com>")), p(t("Subject: Hi")), p(t("Body"))] }] }] });
  assert.equal(parseReport({ text }).from?.address, "alice@gmail.com");
  assert.equal(parseReport({ text }).subject, "Hi");
});

test("a quoted forward (> lines) is still read", () => {
  const text = "> From: Payroll <alice@gmail.com>\n> Subject: Urgent\n>\n> Please send your password immediately.";
  assert.equal(parseReport({ text }).from?.address, "alice@gmail.com");
  assert.notEqual(verdict(text), "safe");
});

test("bold header labels are still read", () => {
  assert.equal(parseReport({ text: "*From:* Payroll <alice@gmail.com>\n*Subject:* Hello there\n\nHi" }).from?.address, "alice@gmail.com");
  assert.equal(parseReport({ text: "**From:** Payroll <alice@gmail.com>\n**Subject:** Hello there\n\nHi" }).subject, "Hello there");
});

test("a link split by bold text is one link with its whole label", () => {
  const text = adf(p(t("acme", "https://outside.example/"), t(".com", "https://outside.example/", [{ type: "strong" }])));
  assert.deepEqual(parseReport({ text }).links, [{ href: "https://outside.example/", text: "acme.com" }]);
});

test("German, Spanish, French, Italian, Portuguese and Dutch headers give a sender and subject", () => {
  for (const [from, subject] of [["Von", "Betreff"], ["De", "Asunto"], ["De", "Objet"], ["Da", "Oggetto"], ["De", "Assunto"], ["Van", "Onderwerp"]]) {
    const r = parseReport({ summary: "?", text: `${from}: Payroll <alice@gmail.com>\n${subject}: Salary\n\nHello` });
    assert.equal(r.from?.address, "alice@gmail.com", from);
    assert.equal(r.subject, "Salary", subject);
  }
});

test("a 'De:' line that isn't an address is not a sender", () => {
  assert.equal(parseReport({ text: "De: lunes a viernes\n\nHola" }).from, null);
});

test("invisible characters inside words don't hide a password request", () => {
  assert.equal(check("From: x <x@example.org>\n\nPlease confirm your pass\u200Bword and p\u00ADin now").features.credentialRequest, true);
});

// ------------------------------------------------ rewritten and defanged links

const SAFE = (u: string) => `https://nam02.safelinks.protection.outlook.com/?url=${encodeURIComponent(u)}&data=05%7C01&reserved=0`;

test("Outlook Safe Links are judged by the real destination", () => {
  const good = `From: GitHub <noreply@github.com>\nSubject: PR merged\n\nView it: [https://github.com/acme/web/pull/482](${SAFE("https://github.com/acme/web/pull/482")})`;
  assert.equal(parseReport({ text: good }).links[0].href, "https://github.com/acme/web/pull/482");
  assert.equal(check(good).features.links[0].textMismatch, false);
  assert.equal(verdict(good), "safe");
  const bad = `From: Support <a@example.org>\n\nPlease open [your file](${SAFE("https://login-micros0ft-securemail.com/owa/")})`;
  assert.equal(check(bad).features.links[0].host, "login-micros0ft-securemail.com");
});

test("Proofpoint and Google redirect links are judged by the real destination", () => {
  const href = (u: string) => parseReport({ text: `Open ${u} now` }).links[0].href;
  assert.equal(href("https://urldefense.com/v3/__https://evil.example/login__;!!AbC!xyz$"), "https://evil.example/login");
  assert.equal(href("https://urldefense.proofpoint.com/v2/url?u=https-3A__evil.example_login&d=DwMF"), "https://evil.example/login");
  assert.equal(href("https://www.google.com/url?q=https%3A%2F%2Fevil.example%2Flogin&sa=D"), "https://evil.example/login");
});

test("a fake or broken rewriter is left as it is", () => {
  const href = (u: string) => parseReport({ text: `Open ${u} now` }).links[0].href;
  const fake = "https://safelinks.protection.outlook.com.evil.example/?url=https%3A%2F%2Fgithub.com";
  assert.equal(href(fake), fake);
  for (const u of ["https://nam02.safelinks.protection.outlook.com/?url=javascript%3Aalert(1", "https://nam02.safelinks.protection.outlook.com/?url=%E0%A4%A", "https://urldefense.com/v3/nothing"]) assert.doesNotThrow(() => href(u));
});

test("defanged links are read", () => {
  const f = check("Got this: hxxps://login-micros0ft-securemail[.]com/owa/ should I open it?").features;
  assert.equal(f.links[0]?.host, "login-micros0ft-securemail.com");
});

test("the org's domain used as a subdomain of someone else's site is a lookalike", () => {
  assert.ok(check("See https://acme.com.outside.example/login").features.reasons.includes("org-lookalike"));
  for (const ok of ["https://acme.atlassian.net/browse/X-1", "https://mail.acme.com/", "https://acme.zendesk.com/"]) {
    assert.ok(!check(`See ${ok}`).features.reasons.includes("org-lookalike"), ok);
  }
});

// ------------------------------------------------ ordinary mail stays safe

const LEGIT: Record<string, string> = {
  lunch: "From: Alice Chen <alice.chen@gmail.com>\nSubject: Lunch\n\nHi! Are you available for lunch tomorrow?",
  interview: "From: Sam Lee <sam.lee@gmail.com>\nSubject: Interview\n\nAre you available on Tuesday at 3pm to meet about the role?",
  otp: "From: GitHub <noreply@github.com>\nSubject: [GitHub] Please verify your device\n\nYour verification code is 123456. If you did not try to sign in, you can ignore this email.",
  receipt: "From: Stripe <receipts@stripe.com>\nSubject: Your receipt from Acme\n\nAmount paid $20.00. Payment method Visa. View your receipt: https://dashboard.stripe.com/receipts/1",
  internal: "From: IT Help Desk <it@acme.com>\nSubject: Planned maintenance Saturday\nAuthentication-Results: mx.acme.com; spf=pass; dkim=pass; dmarc=pass\n\nEmail will be offline from 6 to 8 am. You don't need to do anything.",
  calendar: "From: Google Calendar <calendar-notification@google.com>\nSubject: Invitation: Weekly sync @ Mon\n\nJoin with Google Meet: https://meet.google.com/abc-defg-hij",
  shipping: "From: UPS <mcinfo@ups.com>\nSubject: Your package is on the way\n\nTrack your package: https://www.ups.com/track?tracknum=1Z",
  newsletter: "From: The Verge <newsletter@theverge.com>\nSubject: Tech news today\n\nRead it online: https://www.theverge.com/tech\nUnsubscribe: https://www.theverge.com/unsubscribe",
};
for (const [name, text] of Object.entries(LEGIT)) {
  test(`ordinary mail stays safe: ${name}`, () => {
    const r = check(text);
    assert.equal(r.rules.verdict, "safe", `${r.features.score} ${r.features.reasons.join(",")}`);
  });
}

test("the 'are you available' opener used in gift card and boss scams still counts", () => {
  assert.equal(verdict("From: CEO Dana Fox <dana.fox.ceo@gmail.com>\n\nAre you available? I need a quick favor."), "suspicious");
  assert.equal(verdict("From: Dana Fox <dana.fox.ceo@gmail.com>\n\nAre you at your desk?"), "suspicious");
});

test("the advice never says to block all of gmail.com, and a readable email isn't called empty", () => {
  assert.match(playbookFor("phishing", ["free-mail-request"]).steps[0], /isn't a shared service such as gmail\.com/);
  const comment = (text: string) => {
    const r = check(text, "?");
    return JSON.stringify(buildComment(r.rules, r.features, { escalation: r.escalation, modelUsed: false }));
  };
  assert.doesNotMatch(comment(LEGIT.lunch), /nothing in the report to analyze/);
  assert.match(comment(""), /nothing in the report to analyze/);
});

// ------------------------------------------------ settings and domains

test("domains shared by many organizations can't be saved as the company's own", () => {
  for (const d of ["gmail.com", "outlook.com", "acme.onmicrosoft.com", "acme.github.io", "acme.atlassian.net"]) {
    const r = validateSettings({ orgDomains: `acme.com, ${d}` });
    assert.deepEqual(r.settings.orgDomains, ["acme.com"], d);
    assert.equal(r.errors.length, 1, d);
  }
});

test("country domains keep the company's name, not the whole country", () => {
  assert.equal(registrableDomain("mail.acme.co.il"), "acme.co.il");
  assert.equal(registrableDomain("acme.com.ar"), "acme.com.ar");
  assert.equal(registrableDomain("www.acme.co.uk"), "acme.co.uk");
  assert.equal(registrableDomain("mail.acme.de"), "acme.de");
  assert.deepEqual(validateSettings({ orgDomains: "acme.co.il" }).settings.orgDomains, ["acme.co.il"]);
  assert.equal(validateSettings({ orgDomains: "co.il" }).errors.length, 1);
});

// ------------------------------------------------ campaigns

test("two unrelated reports aren't grouped because the reporters typed the same summary", () => {
  const keys = (text: string) => campaignKeys(check(text, "Is this email phishing or is it real?").features);
  const a = keys("Attachment: a.exe");
  const b = keys("Attachment: b.html");
  assert.deepEqual(a.filter((k) => b.includes(k)), []);
  assert.ok(keys("Subject: Your account will be closed on Friday\n\nAttachment: a.exe").some((k) => k.startsWith("subject:")));
});

// ------------------------------------------------ writes that fail halfway

const PHISH = "From: \"Microsoft 365 Admin\" <no-reply@micros0ft-securemail.com>\n\nConfirm your password: https://login-micros0ft-securemail.com/";
const issueFor = (key: string): IssueSnapshot => ({ key, summary: "?", description: PHISH, projectKey: key.split("-")[0], projectTypeKey: "service_desk", requestTypeName: "Report a suspicious email", labels: [], priorityName: "Medium" });
const campaigns = (primaryKey: string): CampaignStore => ({ join: async (k: string) => ({ id: primaryKey, primaryKey, members: [primaryKey, k], keys: [], firstSeen: "", lastSeen: "" }) }) as CampaignStore;

function fake(key: string, fail: Partial<Record<keyof JiraClient, Error>> = {}) {
  const calls: { op: string; args: unknown[] }[] = [];
  const op = (name: keyof JiraClient, ret?: unknown) => async (...args: unknown[]) => {
    calls.push({ op: name, args });
    if (fail[name]) throw fail[name];
    return ret;
  };
  const jira = {
    getIssue: op("getIssue", issueFor(key)), addInternalComment: op("addInternalComment"), addPublicComment: op("addPublicComment"), updateLabels: op("updateLabels"),
    setPriority: op("setPriority"), linkDuplicate: op("linkDuplicate"), resolve: op("resolve", true),
    hasReporterReply: async (k: string) => calls.some((c) => c.op === "addPublicComment" && c.args[0] === k),
    hasTriageComment: async (k: string) => calls.some((c) => c.op === "addInternalComment" && c.args[0] === k),
  } as unknown as JiraClient;
  return { jira, calls, count: (o: string) => calls.filter((c) => c.op === o).length };
}
const CONFIG = { orgDomains: ["acme.com"], projectKeys: [], autoResolveDuplicates: true };

test("a duplicate that couldn't be linked is left open", async () => {
  for (const status of [403, 500]) {
    const f = fake("SEC-2", { linkDuplicate: new JiraError("link", status, "no") });
    await processReport("SEC-2", { jira: f.jira, store: memoryTriageStore().store, config: CONFIG, campaigns: campaigns("SEC-1") });
    assert.equal(f.count("resolve"), 0, `HTTP ${status}`);
  }
  const ok = fake("SEC-2");
  await processReport("SEC-2", { jira: ok.jira, store: memoryTriageStore().store, config: CONFIG, campaigns: campaigns("SEC-1") });
  assert.equal(ok.count("resolve"), 1);
});

test("a crash right after the reporter's reply doesn't send it twice", async () => {
  const f = fake("SEC-1");
  const { store } = memoryTriageStore();
  const checkpoint = store.checkpoint;
  let died = false;
  store.checkpoint = async (k, pr) => {
    if (!died && pr.done.includes("reply")) { died = true; throw new Error("function timed out"); }
    return checkpoint(k, pr);
  };
  await assert.rejects(processReport("SEC-1", { jira: f.jira, store, config: CONFIG }));
  const out = await processReport("SEC-1", { jira: f.jira, store, config: CONFIG, retry: true });
  assert.equal(out.status, "done");
  assert.equal(f.count("addPublicComment"), 1);
});

test("comments don't name a ticket in another project, which their readers may not be allowed to see", async () => {
  const f = fake("HELP-2");
  await processReport("HELP-2", { jira: f.jira, store: memoryTriageStore().store, config: CONFIG, campaigns: campaigns("SECRET-1") });
  for (const c of f.calls.filter((x) => x.op === "addInternalComment")) {
    const [on, body] = [c.args[0] as string, JSON.stringify(c.args[1])];
    assert.ok(!body.includes(on === "HELP-2" ? "SECRET-1" : "HELP-2"), `comment on ${on} names the other project's ticket`);
  }
  const same = fake("SEC-2");
  await processReport("SEC-2", { jira: same.jira, store: memoryTriageStore().store, config: CONFIG, campaigns: campaigns("SEC-1") });
  assert.ok(JSON.stringify(same.calls.find((c) => c.op === "addInternalComment")).includes("SEC-1"));
});

// ------------------------------------------------ worst-case input stays fast

const BIG: Record<string, string> = {
  "open tags": "<".repeat(64_000), "unclosed links": "<a ".repeat(21_000), "unclosed hrefs": '<a href="'.repeat(7_000), brackets: "[".repeat(64_000), "half links": "[a](".repeat(16_000),
  "many links": "https://a.example/x ".repeat(3_200), "header spaces": `From: ${" ".repeat(60_000)}x`, "quoted name": `From: "${'"'.repeat(60_000)}`, "attachment dots": `attachment ${"a.".repeat(31_000)}`,
  "domain dots": `[${"a.".repeat(95)}](https://a.example) `.repeat(300), quotes: "> ".repeat(32_000), "angle links": "x <https://a.example/> ".repeat(2_900), newlines: `x${"\n".repeat(60_000)}x`, tabs: `Authentication-Results: spf${"\t".repeat(60_000)}`, "no-break spaces": `text${"\u00A0".repeat(60_000)}x`, digits: "1 800 ".repeat(10_000),
};
for (const [name, text] of Object.entries(BIG)) {
  test(`64,000 characters of ${name} take under a second`, () => {
    const start = performance.now();
    check(text);
    const ms = performance.now() - start;
    assert.ok(ms < 1000, `${Math.round(ms)} ms`);
  });
}
