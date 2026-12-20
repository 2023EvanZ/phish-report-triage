// Shared types for the triage core. Nothing here touches Forge, so the core runs and is
// tested under plain `node --test`.

export type Verdict = "phishing" | "suspicious" | "safe";

/** Where a verdict came from. "rules" = deterministic, no model involved. */
export type VerdictSource = "rules" | "model";

export interface TriageResult {
  verdict: Verdict;
  /** 0..1, the classifier's own confidence in `verdict`. */
  confidence: number;
  /** Short human-readable reasons, at most 3. */
  reasons: string[];
  source: VerdictSource;
}
