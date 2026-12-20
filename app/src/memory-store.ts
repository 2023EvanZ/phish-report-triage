// An in-memory TriageStore with the same claim rules as the KVS one, for tests.

import { decideBegin, freshProgress } from "./writeback";
import type { Progress, TriageRecord, TriageStore } from "./writeback";

export function memoryTriageStore() {
  const progress = new Map<string, Progress | Record<string, unknown>>();
  const records: TriageRecord[] = [];
  const store: TriageStore = {
    async begin(issueKey, now, { retry }) {
      if (!progress.has(issueKey)) {
        const fresh = freshProgress(now);
        progress.set(issueKey, structuredClone(fresh));
        return { kind: "new", progress: fresh };
      }
      const d = decideBegin(structuredClone(progress.get(issueKey)), now, retry);
      if (d.kind === "resume") progress.set(issueKey, structuredClone(d.progress));
      return d;
    },
    checkpoint: async (k, p) => void progress.set(k, structuredClone(p)),
    release: async (k) => void progress.delete(k),
    save: async (r) => void records.push(r),
  };
  return { store, progress, records };
}
