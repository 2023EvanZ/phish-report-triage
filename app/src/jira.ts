// The Jira calls the app makes, behind an interface so the write-back logic is tested with
// a fake. The Forge implementation acts as the app (asApp), not as the reporter.

import api, { route } from "@forge/api";
import { REPLY_OPENING } from "./present";

export interface IssueSnapshot {
  key: string;
  summary: string;
  description: unknown;
  projectKey: string;
  /** "service_desk" for JSM projects. */
  projectTypeKey: string;
  labels: string[];
  /** The JSM request type's name ("Report a suspicious email"), when the issue has one. */
  requestTypeName?: string | null;
  issueTypeName?: string;
  /** Current priority name, when the project uses priorities. */
  priorityName?: string | null;
}

/**
 * The request type lives in a site-specific custom field (type vp-origin) whose value is
 * { requestType: { name, ... }, ... }; find it by shape rather than by field id.
 */
export function findRequestTypeName(fields: Record<string, unknown>): string | null {
  for (const v of Object.values(fields)) {
    const rt = (v as { requestType?: { name?: unknown } } | null)?.requestType;
    if (rt && typeof rt.name === "string") return rt.name;
  }
  return null;
}

export interface JiraClient {
  getIssue(key: string): Promise<IssueSnapshot | null>;
  /** A comment only agents see (JSM internal note). */
  addInternalComment(key: string, adf: unknown): Promise<void>;
  updateLabels(key: string, add: string[], remove: string[]): Promise<void>;
  setPriority(key: string, name: string): Promise<void>;
  /** A comment the reporter sees on the portal. */
  addPublicComment(key: string, adf: unknown): Promise<void>;
  /** Marks `duplicateKey` as a duplicate of `originalKey` (falls back to "Relates"). */
  linkDuplicate(duplicateKey: string, originalKey: string): Promise<void>;
  /** Moves the issue to a done-category status. False if no transition without a screen exists. */
  resolve(key: string): Promise<boolean>;
  /** Whether this app already posted its verdict comment (checked only when resuming a crashed attempt). */
  hasTriageComment?(key: string): Promise<boolean>;
  /** Whether this app already replied to the reporter (checked only when resuming a crashed attempt). */
  hasReporterReply?(key: string): Promise<boolean>;
}

/** The verdict comment is the app's own comment that opens with the "Phish Report Triage:" panel. */
export function isTriageComment(c: { author?: { accountType?: string }; body?: { content?: { type?: string }[] } }): boolean {
  const first = c.body?.content?.[0];
  return c.author?.accountType === "app" && first?.type === "panel" && JSON.stringify(first).includes("Phish Report Triage: ");
}

/** The reporter's reply is the app's own public comment that opens with "Thanks for reporting this." */
export function isReporterReply(c: { author?: { accountType?: string }; jsdPublic?: boolean; body?: { content?: { type?: string }[] } }): boolean {
  const first = c.body?.content?.[0];
  return c.author?.accountType === "app" && c.jsdPublic !== false && first?.type === "paragraph" && JSON.stringify(first).includes(REPLY_OPENING);
}

export class JiraError extends Error {
  readonly op: string;
  readonly status: number;
  constructor(op: string, status: number, detail: string) {
    super(`${op} failed: HTTP ${status} ${detail.slice(0, 300)}`);
    this.op = op;
    this.status = status;
  }
}

async function check(op: string, res: { ok: boolean; status: number; text(): Promise<string> }): Promise<void> {
  if (!res.ok) throw new JiraError(op, res.status, await res.text().catch(() => ""));
}

const JSON_HEADERS = { Accept: "application/json", "Content-Type": "application/json" };

type JiraComment = Parameters<typeof isTriageComment>[0] & Parameters<typeof isReporterReply>[0];

async function recentComments(key: string): Promise<JiraComment[]> {
  const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/comment?orderBy=-created&maxResults=50`, { headers: { Accept: "application/json" } });
  await check("getComments", res);
  return ((await res.json()) as { comments?: JiraComment[] }).comments ?? [];
}

export const forgeJira: JiraClient = {
  async getIssue(key) {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}?fields=*all`, { headers: { Accept: "application/json" } });
    if (res.status === 404) return null;
    await check("getIssue", res);
    const body = (await res.json()) as {
      key: string;
      fields: { summary?: string; description?: unknown; labels?: string[]; project?: { key?: string; projectTypeKey?: string }; issuetype?: { name?: string }; priority?: { name?: string } | null } & Record<string, unknown>;
    };
    return {
      key: body.key,
      summary: body.fields.summary ?? "",
      description: body.fields.description ?? null,
      projectKey: body.fields.project?.key ?? "",
      projectTypeKey: body.fields.project?.projectTypeKey ?? "",
      labels: body.fields.labels ?? [],
      requestTypeName: findRequestTypeName(body.fields),
      issueTypeName: body.fields.issuetype?.name ?? "",
      priorityName: body.fields.priority?.name ?? null,
    };
  },

  async addInternalComment(key, adf) {
    // The sd.public.comment property marks the comment internal in JSM; other project
    // types ignore it.
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/comment`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ body: adf, properties: [{ key: "sd.public.comment", value: { internal: true } }] }),
    });
    await check("addInternalComment", res);
  },

  async updateLabels(key, add, remove) {
    const ops = [...remove.map((l) => ({ remove: l })), ...add.map((l) => ({ add: l }))];
    if (!ops.length) return;
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}?notifyUsers=false`, {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ update: { labels: ops } }),
    });
    await check("updateLabels", res);
  },

  async setPriority(key, name) {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}?notifyUsers=false`, {
      method: "PUT",
      headers: JSON_HEADERS,
      body: JSON.stringify({ fields: { priority: { name } } }),
    });
    await check("setPriority", res);
  },

  async addPublicComment(key, adf) {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/comment`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ body: adf, properties: [{ key: "sd.public.comment", value: { internal: false } }] }),
    });
    await check("addPublicComment", res);
  },

  async linkDuplicate(duplicateKey, originalKey) {
    // Jira's REST quirk: the inwardIssue takes the type's outward description, so this
    // reads "<duplicateKey> duplicates <originalKey>". Unverified on a live site.
    const link = (type: string) =>
      api.asApp().requestJira(route`/rest/api/3/issueLink`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ type: { name: type }, inwardIssue: { key: duplicateKey }, outwardIssue: { key: originalKey } }),
      });
    let res = await link("Duplicate");
    if (res.status === 404 || res.status === 400) res = await link("Relates"); // site without the Duplicate type
    await check("linkDuplicate", res);
  },

  async hasTriageComment(key) {
    return (await recentComments(key)).some(isTriageComment);
  },

  async hasReporterReply(key) {
    return (await recentComments(key)).some(isReporterReply);
  },

  async resolve(key) {
    const res = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/transitions`, { headers: { Accept: "application/json" } });
    await check("getTransitions", res);
    const { transitions = [] } = (await res.json()) as {
      transitions?: { id: string; name: string; hasScreen?: boolean; to?: { statusCategory?: { key?: string } } }[];
    };
    // Transitions with a screen usually require fields (e.g. resolution) we can't guess.
    const done = transitions.filter((t) => t.to?.statusCategory?.key === "done" && !t.hasScreen);
    const pick = done.find((t) => /resolve|duplicate/i.test(t.name)) ?? done[0];
    if (!pick) return false;
    const post = await api.asApp().requestJira(route`/rest/api/3/issue/${key}/transitions`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ transition: { id: pick.id } }),
    });
    await check("resolve", post);
    return true;
  },
};
