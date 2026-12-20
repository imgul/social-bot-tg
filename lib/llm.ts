/** OpenAI-compatible chat client with heuristic fallback. */

import { config } from "./config";

export async function chat(
  prompt: string,
  opts: { system?: string; jsonMode?: boolean; temperature?: number; maxTokens?: number } = {}
): Promise<string | null> {
  if (!config.llmAvailable) return null;
  const messages: any[] = [];
  if (opts.system) messages.push({ role: "system", content: opts.system });
  messages.push({ role: "user", content: prompt });
  const payload: any = {
    model: config.llmModel,
    messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens: opts.maxTokens ?? 2000,
  };
  if (opts.jsonMode) payload.response_format = { type: "json_object" };
  try {
    const res = await fetch(`${config.llmBaseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.llmApiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content ?? null;
  } catch {
    return null;
  }
}

export async function chatJson(
  prompt: string,
  opts: { system?: string } = {}
): Promise<Record<string, any> | null> {
  const raw = await chat(prompt, { ...opts, jsonMode: true, temperature: 0.2 });
  return raw ? parseJsonLoose(raw) : null;
}

export function parseJsonLoose(raw: string): Record<string, any> | null {
  let s = raw.trim();
  if (s.startsWith("```")) s = s.replace(/^```[a-zA-Z]*\n?|\n?```$/g, "");
  try {
    const obj = JSON.parse(s);
    return obj && typeof obj === "object" && !Array.isArray(obj) ? obj : null;
  } catch {
    const m = s.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        const obj = JSON.parse(m[0]);
        return obj && typeof obj === "object" ? obj : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}
