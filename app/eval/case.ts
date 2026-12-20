// One labeled report: what an employee would paste into "Report a suspicious email".
// All cases are fictional. Phishing domains use made-up names; real brand domains appear
// only in benign cases, as the legitimate sender.

import type { ReportInput } from "../src/core/report.ts";

export type Label = "phishing" | "benign";

export interface EvalCase {
  id: string;
  label: Label;
  /** Short kind, for the per-category table (e.g. "credential", "bec", "it-notice"). */
  category: string;
  input: ReportInput;
  /** Why it's labeled this way / what makes it hard. */
  note?: string;
}

/** The organization the cases are reported in. */
export const ORG_DOMAINS = ["acme.com"];

export const email = (lines: string[]) => lines.join("\n");
