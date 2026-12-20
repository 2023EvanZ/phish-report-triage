// The only file that imports @forge/llm. Calling it needs the `llm` module in manifest.yml,
// which is deliberately absent until billing is approved (see PLAN.md, day 5).

import { chat } from "@forge/llm";
import { DEFAULT_MODEL } from "./model";
import type { ModelClient } from "./model";

export function forgeModel(model: string = DEFAULT_MODEL): ModelClient {
  return async ({ system, user }) => {
    const res = await chat({
      model,
      temperature: 0,
      max_completion_tokens: 300,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });
    const content = res.choices[0]?.message.content ?? "";
    const text = typeof content === "string" ? content : content.map((p) => p.text).join("");
    return {
      text,
      usage: res.usage ? { inputTokens: res.usage.input_tokens ?? 0, outputTokens: res.usage.output_tokens ?? 0 } : undefined,
    };
  };
}
