// Backend for the admin settings page. Every call re-checks that the caller is a Jira
// admin; input is validated before anything is stored.

import Resolver from "@forge/resolver";
import { callerIsJiraAdmin, loadSettings, saveSettings } from "./settings";
import { validateSettings } from "./settings-core";
import { readConfig } from "./writeback";

const resolver = new Resolver();

resolver.define("getSettings", async () => {
  if (!(await callerIsJiraAdmin())) return { ok: false, error: "Only Jira admins can view these settings." };
  const stored = await loadSettings();
  const env = readConfig(process.env);
  return {
    ok: true,
    settings: {
      orgDomains: stored?.orgDomains ?? env.orgDomains,
      projectKeys: stored?.projectKeys ?? env.projectKeys,
      reporterReply: stored?.reporterReply ?? env.reporterReply ?? true,
      autoResolveDuplicates: stored?.autoResolveDuplicates ?? env.autoResolveDuplicates ?? false,
      updatedAt: stored?.updatedAt ?? null,
    },
  };
});

resolver.define("saveSettings", async ({ payload }) => {
  if (!(await callerIsJiraAdmin())) return { ok: false, errors: ["Only Jira admins can change these settings."] };
  const { settings, errors } = validateSettings(payload);
  if (errors.length) return { ok: false, errors };
  await saveSettings(settings);
  return { ok: true, settings };
});

export const adminHandler = resolver.getDefinitions();
