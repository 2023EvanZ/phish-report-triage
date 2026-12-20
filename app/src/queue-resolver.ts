// Backend for the review queue page. The ticket list comes from a Jira search run as the
// viewing user, so Jira's own permissions decide which reports they see.

import api, { route } from "@forge/api";
import Resolver from "@forge/resolver";
import { buildQueue, QUEUE_JQL, QUEUE_PAGE_SIZE, type QueueIssue } from "./review-queue";
import { getTriageRecord } from "./store";
import type { TriageRecord } from "./writeback";

const resolver = new Resolver();
const CONCURRENCY = 10;

resolver.define("getQueue", async () => {
  const res = await api.asUser().requestJira(route`/rest/api/3/search/jql`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ jql: QUEUE_JQL, fields: ["summary"], maxResults: QUEUE_PAGE_SIZE }),
  });
  if (!res.ok) throw new Error(`search failed: HTTP ${res.status}`);
  const body = (await res.json()) as { issues?: { key: string; fields?: { summary?: string } }[]; nextPageToken?: string; isLast?: boolean };
  const issues: QueueIssue[] = (body.issues ?? []).map((i) => ({ key: i.key, summary: i.fields?.summary ?? "" }));
  const records = new Map<string, TriageRecord | null>();
  for (let i = 0; i < issues.length; i += CONCURRENCY) {
    await Promise.all(issues.slice(i, i + CONCURRENCY).map(async ({ key }) => records.set(key, await getTriageRecord(key))));
  }
  return buildQueue(issues, records, { truncated: !!body.nextPageToken || body.isLast === false });
});

export const queueHandler = resolver.getDefinitions();
