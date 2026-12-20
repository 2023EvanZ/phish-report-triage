// Scoring over (label, prediction) pairs. Two views, because they cost different things:
// - "flagged" = phishing or suspicious: did the report get a security analyst's attention?
//   Recall here is what matters most (a missed phish stays in someone's inbox).
// - "phishing" only: would the app auto-act (tell the reporter it's phishing, group it)?
//   False positives here are the expensive ones.

import type { Verdict } from "../src/core/types.ts";
import type { Label } from "./case.ts";

export interface Outcome {
  id: string;
  category: string;
  label: Label;
  verdict: Verdict;
  score: number;
  escalate: boolean;
}

export interface Confusion {
  tp: number;
  fp: number;
  fn: number;
  tn: number;
  precision: number | null;
  recall: number | null;
  falsePositiveRate: number | null;
}

const ratio = (a: number, b: number) => (b === 0 ? null : a / b);

export function confusion(outcomes: Outcome[], positive: (v: Verdict) => boolean): Confusion {
  let tp = 0, fp = 0, fn = 0, tn = 0;
  for (const o of outcomes) {
    const pos = positive(o.verdict);
    if (o.label === "phishing") pos ? tp++ : fn++;
    else pos ? fp++ : tn++;
  }
  return { tp, fp, fn, tn, precision: ratio(tp, tp + fp), recall: ratio(tp, tp + fn), falsePositiveRate: ratio(fp, fp + tn) };
}

export const flagged = (v: Verdict) => v !== "safe";
export const phishingOnly = (v: Verdict) => v === "phishing";

export const pct = (x: number | null) => (x === null ? "n/a" : `${Math.round(x * 100)}%`);
