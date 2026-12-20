// Public surface of the triage core.
import { extractFeatures } from "./features";
import type { FeatureOptions, ReportFeatures } from "./features";
import { shouldEscalate } from "./policy";
import type { EscalationDecision } from "./policy";
import type { ReportInput } from "./report";
import { rulesVerdict } from "./rules";
import type { TriageResult } from "./types";

export * from "./types";
export { extractFeatures } from "./features";
export type { FeatureOptions, LinkFeature, ReportFeatures, ReportReason } from "./features";
export { parseReport, parseMailbox, extractLinks } from "./report";
export type { ReportInput, ParsedReport, Mailbox } from "./report";
export { rulesVerdict, topReasons, REASON_TEXT, REASON_PRIORITY, RULES_PHISHING_SCORE, RULES_SUSPICIOUS_SCORE } from "./rules";
export { shouldEscalate, combine, DEFAULT_POLICY } from "./policy";
export type { EscalationDecision, EscalationReason } from "./policy";
export { redactReport, redactText, redactUrl } from "./redact";
export { parseVerdict } from "./vendor/parse";

export interface RulesTriage {
  features: ReportFeatures;
  rules: TriageResult;
  escalation: EscalationDecision;
}

/** Everything the rules can say about a report, plus whether the model should be asked. */
export function triageWithRules(input: ReportInput, opts: FeatureOptions = {}): RulesTriage {
  const features = extractFeatures(input, opts);
  return { features, rules: rulesVerdict(features), escalation: shouldEscalate(features) };
}
