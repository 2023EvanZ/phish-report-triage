// The model behind an interface, so write-back and the eval can run against a fake. Only
// forge-model.ts touches @forge/llm, and index.ts only loads it when the model is switched
// on: with TRIAGE_MODEL unset (the default) no model call can happen and nothing is billed.

import { buildUserPrompt, interpretModelOutput, SYSTEM_PROMPT } from "./core/prompt";
import type { ModelAnswer } from "./core/prompt";
import type { ReportFeatures } from "./core/features";

export const DEFAULT_MODEL = "claude-haiku-5-5";

export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
}

/** One chat completion: system + user prompt in, text out. */
export type ModelClient = (req: { system: string; user: string }) => Promise<{ text: string; usage?: ModelUsage }>;

export type ModelOutcome = ModelAnswer & { usage?: ModelUsage };

/** Asks the model about an already-redacted report. Never throws: failures fall back to the rules. */
export async function askModel(redacted: ReportFeatures, client: ModelClient): Promise<ModelOutcome> {
  try {
    const { text, usage } = await client({ system: SYSTEM_PROMPT, user: buildUserPrompt(redacted) });
    return { ...interpretModelOutput(text), usage };
  } catch (e) {
    return { ok: false, error: `model call failed: ${(e as Error).message}` };
  }
}

/** TRIAGE_MODEL=on switches the model on; anything else (including unset) leaves it off. */
export function modelEnabled(env: Record<string, string | undefined>): boolean {
  return (env.TRIAGE_MODEL ?? "").trim().toLowerCase() === "on";
}
