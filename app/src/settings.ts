// Admin settings in Forge KVS, plus the effective config every function uses.

import api, { route } from "@forge/api";
import kvs from "@forge/kvs";
import { mergeConfig } from "./settings-core";
import type { StoredSettings } from "./settings-core";
import { readConfig } from "./writeback";
import type { TriageConfig } from "./writeback";

const SETTINGS_KEY = "settings:v1";

/**
 * Throws on a storage failure rather than quietly running on different (environment)
 * settings: the queue retries the triage, and the admin page shows an error.
 */
export async function loadSettings(): Promise<StoredSettings | null> {
  return ((await kvs.get(SETTINGS_KEY)) as StoredSettings | undefined) ?? null;
}

export async function saveSettings(s: StoredSettings): Promise<void> {
  await kvs.set(SETTINGS_KEY, { ...s, updatedAt: new Date().toISOString() });
}

/** Environment defaults, overridden by whatever an admin saved. */
export async function effectiveConfig(): Promise<TriageConfig> {
  return mergeConfig(readConfig(process.env), await loadSettings());
}

/**
 * Defence in depth: the admin page is only shown to Jira admins, but the resolver checks
 * again, as the calling user, before reading or changing settings.
 */
export async function callerIsJiraAdmin(): Promise<boolean> {
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`, { headers: { Accept: "application/json" } });
    if (!res.ok) return false;
    const body = (await res.json()) as { permissions?: { ADMINISTER?: { havePermission?: boolean } } };
    return body.permissions?.ADMINISTER?.havePermission === true;
  } catch {
    return false;
  }
}
