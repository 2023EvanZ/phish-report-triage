import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeConfig, validateSettings, MAX_DOMAINS } from "../src/settings-core.ts";
import { readConfig } from "../src/writeback.ts";

test("domains are cleaned: case, @, scheme, path, trailing dot, duplicates", () => {
  const { settings, errors } = validateSettings({ orgDomains: "Acme.com, @acme.co.uk https://acme.io/login acme.com. ACME.COM" });
  assert.deepEqual(errors, []);
  assert.deepEqual(settings.orgDomains, ["acme.com", "acme.co.uk", "acme.io"]);
});

test("bad domains and project keys are reported, not stored", () => {
  const { errors } = validateSettings({ orgDomains: ["localhost", "a b.com", "<script>.com", "x@acme.com"], projectKeys: "sec, 9BAD, toolongprojectkey" });
  assert.equal(errors.length, 6);
});

test("project keys are upper-cased and toggles default safely", () => {
  const { settings } = validateSettings({ projectKeys: ["sec", "itsm_2"] });
  assert.deepEqual(settings.projectKeys, ["SEC", "ITSM_2"]);
  assert.equal(settings.reporterReply, true);
  assert.equal(settings.autoResolveDuplicates, false);
});

test("non-object input yields empty settings, not a crash", () => {
  for (const v of [null, undefined, 42, "x", []]) assert.deepEqual(validateSettings(v).errors, []);
});

test("too many domains is an error", () => {
  const many = Array.from({ length: MAX_DOMAINS + 1 }, (_, i) => `d${i}.com`);
  assert.ok(validateSettings({ orgDomains: many }).errors.some((e) => e.includes("At most")));
});

test("stored settings override the environment field by field", () => {
  const env = readConfig({ ORG_DOMAINS: "env.com", TRIAGE_PROJECTS: "ENV", REPORTER_REPLY: "off" });
  assert.deepEqual(mergeConfig(env, null), env);
  const merged = mergeConfig(env, { orgDomains: ["acme.com"], projectKeys: [], reporterReply: true, autoResolveDuplicates: true });
  assert.deepEqual(merged, { orgDomains: ["acme.com"], projectKeys: [], reporterReply: true, autoResolveDuplicates: true });
  assert.deepEqual(mergeConfig(env, { orgDomains: [] }).orgDomains, [], "a cleared list stays cleared");
  assert.deepEqual(mergeConfig(env, { reporterReply: true }).orgDomains, ["env.com"], "unset falls back");
});

test("subdomains are stored as the registrable domain the engine compares", () => {
  assert.deepEqual(validateSettings({ orgDomains: "mail.acme.com, eu.acme.co.uk, acme.com" }).settings.orgDomains, ["acme.com", "acme.co.uk"]);
});
