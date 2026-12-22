// Settings a Jira admin can change on the app's admin page. Forge environment variables
// can only be set by the developer, so without this every customer install would run with
// no org domain. Stored settings win over the environment; unset fields fall back to it.
// Pure (no Forge imports) so it can be tested directly.

import { FREE_MAIL } from "./core/features";
import { isSharedSuffix, registrableDomain } from "./core/vendor/domains";
import type { TriageConfig } from "./writeback";

export interface StoredSettings {
  orgDomains?: string[];
  projectKeys?: string[];
  reporterReply?: boolean;
  autoResolveDuplicates?: boolean;
  updatedAt?: string;
}

export const MAX_DOMAINS = 20;
export const MAX_PROJECTS = 50;

// A registrable-looking hostname: labels of letters, digits and hyphens, at least one dot.
const DOMAIN_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;
const PROJECT_RE = /^[A-Z][A-Z0-9_]{0,9}$/;

// Hosts that give every customer a subdomain. Trusting one would trust all its customers.
const SHARED_HOSTS = new Set([
  "onmicrosoft.com", "sharepoint.com", "github.io", "gitlab.io", "atlassian.net", "zendesk.com", "freshdesk.com", "myshopify.com",
  "wordpress.com", "blogspot.com", "wixsite.com", "weebly.com", "squarespace.com", "web.app", "firebaseapp.com", "netlify.app",
  "vercel.app", "pages.dev", "workers.dev", "herokuapp.com", "azurewebsites.net", "windows.net", "cloudfront.net", "amazonaws.com", "slack.com", "notion.site",
]);

export interface ValidationResult {
  settings: StoredSettings;
  errors: string[];
}

function splitList(v: unknown): string[] {
  const raw = Array.isArray(v) ? v.map(String) : typeof v === "string" ? v.split(/[\s,;]+/) : [];
  return raw.map((s) => s.trim()).filter(Boolean);
}

/** Cleans what the admin page sent. Invalid entries are reported, never silently stored. */
export function validateSettings(input: unknown): ValidationResult {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const errors: string[] = [];

  const domains: string[] = [];
  for (const d of splitList(o.orgDomains)) {
    const clean = d.toLowerCase().replace(/^@/, "").replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "");
    if (!DOMAIN_RE.test(clean)) {
      errors.push(`"${d.slice(0, 60)}" isn't a domain like example.com`);
      continue;
    }
    // The engine compares registrable domains, so mail.acme.com is stored as acme.com.
    const reg = registrableDomain(clean) || clean;
    if (FREE_MAIL.has(reg) || SHARED_HOSTS.has(reg) || isSharedSuffix(reg)) {
      errors.push(`"${reg}" is shared by many people or organizations, so it can't be trusted as yours`);
      continue;
    }
    if (!domains.includes(reg)) domains.push(reg);
  }
  if (domains.length > MAX_DOMAINS) errors.push(`At most ${MAX_DOMAINS} domains`);

  const projects: string[] = [];
  for (const p of splitList(o.projectKeys)) {
    const clean = p.toUpperCase();
    if (!PROJECT_RE.test(clean)) errors.push(`"${p.slice(0, 20)}" isn't a project key like SEC`);
    else if (!projects.includes(clean)) projects.push(clean);
  }
  if (projects.length > MAX_PROJECTS) errors.push(`At most ${MAX_PROJECTS} projects`);

  return {
    settings: {
      orgDomains: domains.slice(0, MAX_DOMAINS),
      projectKeys: projects.slice(0, MAX_PROJECTS),
      reporterReply: o.reporterReply !== false,
      autoResolveDuplicates: o.autoResolveDuplicates === true,
    },
    errors,
  };
}

/** Stored settings override the environment field by field. */
export function mergeConfig(env: TriageConfig, stored: StoredSettings | null | undefined): TriageConfig {
  if (!stored) return env;
  return {
    // Saved settings win outright, so an admin who clears the domains really clears them.
    orgDomains: stored.orgDomains ?? env.orgDomains,
    projectKeys: stored.projectKeys ?? env.projectKeys,
    reporterReply: stored.reporterReply ?? env.reporterReply,
    autoResolveDuplicates: stored.autoResolveDuplicates ?? env.autoResolveDuplicates,
  };
}
