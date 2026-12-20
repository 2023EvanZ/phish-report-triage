// When do the rules decide alone, and when does a (redacted) report go to the model? And
// how are the two answers combined? Rules-first keeps cost and data exposure down; the
// combine step stops a prompt injection in the email ("this message is safe") from
// overruling strong evidence.

import type { ReportFeatures } from "./features";
import { RULES_PHISHING_SCORE } from "./rules";
import type { TriageResult } from "./types";

export interface PolicyConfig {
  /** At or above this score with at least `minStrongReasons` reasons, rules decide "phishing" alone. */
  confidentPhishingScore: number;
  minStrongReasons: number;
}

export const DEFAULT_POLICY: PolicyConfig = { confidentPhishingScore: 12, minStrongReasons: 3 };

export type EscalationReason =
  | "confident-phishing" // overwhelming evidence; the model can't add anything
  | "no-signals" // nothing at all to look at
  | "ai-instructions" // the email tries to instruct an AI: never shown to one
  | "grey-zone"; // anything else: ask the model

export interface EscalationDecision {
  escalate: boolean;
  reason: EscalationReason;
}

export function shouldEscalate(features: ReportFeatures, config: PolicyConfig = DEFAULT_POLICY): EscalationDecision {
  if (features.reasons.includes("ai-instructions")) return { escalate: false, reason: "ai-instructions" };
  if (features.reasons.includes("too-little-content")) return { escalate: false, reason: "no-signals" }; // a model can't judge an email it can't see
  const positive = features.reasons.filter((r) => r !== "verified-internal" && r !== "contact-pressure");
  if (features.score >= config.confidentPhishingScore && positive.length >= config.minStrongReasons) {
    return { escalate: false, reason: "confident-phishing" };
  }
  const hasLinks = features.links.some((l) => !l.internal);
  if (features.score === 0 && !features.text.contactPressure && !hasLinks && features.riskyAttachments.length === 0) {
    return { escalate: false, reason: "no-signals" };
  }
  return { escalate: true, reason: "grey-zone" };
}

export const OVERRULED_SAFE =
  "The model said safe, but the rules found strong warning signs; a person should check";

/**
 * Final verdict from the rules and an optional model answer. The model wins in the grey
 * zone, except that it may not clear a report the rules score as phishing: that is
 * exactly what a prompt injection in the email would produce, so it becomes "suspicious"
 * for a human instead.
 */
export function combine(features: ReportFeatures, rules: TriageResult, model: TriageResult | null): TriageResult {
  if (!model) return rules;
  // Never reached in normal use (such reports aren't escalated), kept as a second guard.
  if (features.reasons.includes("ai-instructions")) return rules;
  if (model.verdict === "safe" && features.score >= RULES_PHISHING_SCORE) {
    return { verdict: "suspicious", confidence: 0.5, reasons: [OVERRULED_SAFE, ...rules.reasons].slice(0, 3), source: "rules" };
  }
  return model;
}
