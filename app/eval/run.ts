// Scores the rules on the eval set. Usage:
//   npx tsx eval/run.ts            dev set, prints a table and every miss
//   npx tsx eval/run.ts --heldout  held-out set 2 (report only; never tune on it)
//   add --write to save a Markdown report to eval/results/
// Never calls a model. It does estimate what asking the model about the grey-zone cases
// would cost, from the exact prompts the app would send.
import { mkdirSync, writeFileSync } from "node:fs";
import { redactReport, triageWithRules } from "../src/core/index.ts";
import { buildUserPrompt, SYSTEM_PROMPT } from "../src/core/prompt.ts";
import { ORG_DOMAINS, type EvalCase } from "./case.ts";
import { DEV_CASES } from "./cases/dev.ts";
import { HELDOUT1_CASES } from "./cases/heldout.ts";
import { HELDOUT2_CASES } from "./cases/heldout2.ts";
import { confusion, flagged, pct, phishingOnly, type Outcome } from "./metrics.ts";

const heldout = process.argv.includes("--heldout");
const write = process.argv.includes("--write");
// Held-out set 1 was spent (see cases/heldout.ts) and now counts as development data.
const cases: EvalCase[] = heldout ? HELDOUT2_CASES : [...DEV_CASES, ...HELDOUT1_CASES];
const setName = heldout ? "held-out-2" : "dev";

const outcomes: (Outcome & { reasons: string[]; promptChars: number })[] = cases.map((c) => {
  const { features, rules, escalation } = triageWithRules(c.input, { orgDomains: ORG_DOMAINS });
  return {
    id: c.id, category: c.category, label: c.label, verdict: rules.verdict, score: features.score,
    escalate: escalation.escalate, reasons: features.reasons,
    promptChars: escalation.escalate ? SYSTEM_PROMPT.length + buildUserPrompt(redactReport(features)).length : 0,
  };
});

const f = confusion(outcomes, flagged);
const p = confusion(outcomes, phishingOnly);
const escalated = outcomes.filter((o) => o.escalate).length;
// Haiku 5.5 on Forge: $0.50 per 1M input tokens, $2.50 per 1M output (Forge pricing, Nov 2026).
// ~3.5 characters per token over-counts English a little, and every answer is assumed to
// hit the 300-token cap, so these are upper bounds.
const inputTokens = Math.ceil(outcomes.reduce((n, o) => n + o.promptChars, 0) / 3.5);
const outputTokens = escalated * 300;
const costUsd = (inputTokens * 0.5 + outputTokens * 2.5) / 1e6;
const perReport = escalated ? costUsd / escalated : 0;
const wrong = outcomes.filter((o) => (o.label === "phishing" ? o.verdict === "safe" : o.verdict !== "safe"));

const lines = [
  `## Rules only, ${setName} set (${cases.length} cases: ${f.tp + f.fn} phishing, ${f.fp + f.tn} benign)`,
  "",
  "| View | Recall | Precision | False-positive rate |",
  "|---|---|---|---|",
  `| Flagged (phishing or suspicious) | ${pct(f.recall)} (${f.tp}/${f.tp + f.fn}) | ${pct(f.precision)} | ${pct(f.falsePositiveRate)} (${f.fp}/${f.fp + f.tn}) |`,
  `| Phishing verdict only | ${pct(p.recall)} (${p.tp}/${p.tp + p.fn}) | ${pct(p.precision)} | ${pct(p.falsePositiveRate)} (${p.fp}/${p.fp + p.tn}) |`,
  "",
  `Sent to the model (grey zone): ${escalated}/${cases.length}.`,
  "",
  `Estimated cost to ask claude-haiku-5-5 about those ${escalated} (upper bound, not run): ` +
    `~${inputTokens.toLocaleString("en-US")} input + ${outputTokens.toLocaleString("en-US")} output tokens = $${costUsd.toFixed(4)} ` +
    `(~$${perReport.toFixed(5)} per escalated report).`,
  "",
  "| Case | Label | Verdict | Score | Model? | Reasons |",
  "|---|---|---|---|---|---|",
  ...outcomes.map(
    (o) => `| ${o.id} | ${o.label} | ${o.verdict}${(o.label === "phishing") === (o.verdict === "safe") ? " ✗" : ""} | ${o.score} | ${o.escalate ? "yes" : "no"} | ${o.reasons.join(", ")} |`,
  ),
];

console.log(lines.join("\n"));
if (wrong.length) console.log(`\nMisses: ${wrong.map((o) => o.id).join(", ")}`);

if (write) {
  mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "").slice(0, 17);
  const file = new URL(`./results/${stamp}-rules-${setName}.md`, import.meta.url);
  writeFileSync(file, `# Eval: rules only, ${setName} set, ${new Date().toISOString()}\n\n${lines.join("\n")}\n`);
  console.log(`\nWrote ${file.pathname}`);
}
