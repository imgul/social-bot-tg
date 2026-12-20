/** OpenAI-compatible chat client with heuristic fallback.
 *
 * Config precedence: `llm_settings` row in the DB (set from the app's
 * Model & API section) overlays the LLM_* environment variables.
 * An empty/absent key anywhere means heuristic mode (chat returns null).
 */

import { config } from "./config";
import { getSetting } from "./db";
import { providerById, resolveLlmSelection, type LlmSelection } from "./llm-providers";

export type LlmCfg = {
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
};

/** Pure resolution: settings overlay env. Exported for unit tests. */
export function resolveLlmConfig(settings: any): LlmCfg | null {
  const s = settings && typeof settings === "object" ? settings : {};
  const hasSettings = Boolean(s.api_key || s.base_url || s.model);
  const baseUrl = (
    (hasSettings && s.base_url ? String(s.base_url) : "") ||
    config.llmBaseUrl
  ).replace(/\/+$/, "");
  const apiKey = (hasSettings && s.api_key ? String(s.api_key) : "") || config.llmApiKey;
  const model = (hasSettings && s.model ? String(s.model) : "") || config.llmModel;
  const temperature =
    typeof s.temperature === "number" && s.temperature >= 0 && s.temperature <= 2
      ? s.temperature
      : 0.4;
  if (!apiKey) return null;
  return { baseUrl, apiKey, model, temperature };
}

let cache: { cfg: LlmCfg | null; at: number } | null = null;
const CACHE_MS = 30_000;

export async function getLlmConfig(selection?: LlmSelection | null): Promise<LlmCfg | null> {
  let cfg: LlmCfg | null;
  if (cache && Date.now() - cache.at < CACHE_MS) {
    cfg = cache.cfg;
  } else {
    let settings: any = null;
    try {
      settings = await getSetting<any>("llm_settings", null);
    } catch {
      settings = null;
    }
    cfg = resolveLlmConfig(settings);
    cache = { cfg, at: Date.now() };
  }
  if (!selection) return cfg;
  const provider = selection.provider ? providerById(selection.provider) : undefined;
  if (selection.provider && (!provider || (selection.provider === "custom" && !selection.base_url?.trim()))) return null;
  const override = resolveLlmSelection(selection);
  // Local Ollama's OpenAI-compatible endpoint does not require an API key.
  if (!cfg && selection.provider === "ollama") {
    return {
      baseUrl: override.baseUrl || provider!.baseUrl,
      apiKey: "",
      model: override.model || provider!.defaultModel,
      temperature: 0.4,
    };
  }
  if (!cfg) return null;
  return { ...cfg, ...override };
}

/** Call after saving llm_settings so the next chat() sees it. */
export function invalidateLlmConfig(): void {
  cache = null;
}

export async function llmStatus(): Promise<{
  available: boolean;
  model: string | null;
  source: "settings" | "env" | "none";
}> {
  let settings: any = null;
  try {
    settings = await getSetting<any>("llm_settings", null);
  } catch {
    settings = null;
  }
  const cfg = resolveLlmConfig(settings);
  if (!cfg) return { available: false, model: null, source: "none" };
  const source = settings?.api_key ? "settings" : config.llmApiKey ? "env" : "settings";
  return { available: true, model: cfg.model, source };
}

export async function chat(
  prompt: string,
  opts: { system?: string; jsonMode?: boolean; temperature?: number; maxTokens?: number; llm?: LlmSelection | null } = {}
): Promise<string | null> {
  const cfg = await getLlmConfig(opts.llm);
  if (!cfg) return null;
  const messages: any[] = [];
  if (opts.system) messages.push({ role: "system", content: opts.system });
  messages.push({ role: "user", content: prompt });
  const payload: any = {
    model: cfg.model,
    messages,
    temperature: opts.temperature ?? cfg.temperature,
    max_tokens: opts.maxTokens ?? 2000,
  };
  if (opts.jsonMode) payload.response_format = { type: "json_object" };
  try {
    let res = await fetch(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok && opts.jsonMode && payload.response_format) {
      // some OpenAI-compatible providers (e.g. Gemini compat) reject
      // response_format — retry once without it; parseJsonLoose handles
      // prose-wrapped JSON
      delete payload.response_format;
      res = await fetch(`${cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(90_000),
      });
    }
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content ?? null;
  } catch {
    return null;
  }
}

/** Round-trip a tiny prompt through the given (or saved) config. */
export async function testLlm(draft?: Partial<LlmCfg>): Promise<{
  ok: boolean;
  model?: string;
  latencyMs?: number;
  error?: string;
}> {
  let base: LlmCfg | null;
  if (draft && (draft.apiKey || draft.baseUrl || draft.model)) {
    base = resolveLlmConfig({
      api_key: draft.apiKey,
      base_url: draft.baseUrl,
      model: draft.model,
      temperature: draft.temperature,
    });
  } else {
    base = await getLlmConfig();
  }
  if (!base) return { ok: false, error: "No API key configured — save a key first." };
  const started = Date.now();
  try {
    const res = await fetch(`${base.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${base.apiKey}`,
      },
      body: JSON.stringify({
        model: base.model,
        messages: [{ role: "user", content: "Reply with the single word: pong" }],
        max_tokens: 10,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(20_000),
    });
    const latencyMs = Date.now() - started;
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      // OpenAI-style errors: { error: { message } }
      return {
        ok: false,
        error:
          data?.error?.message ||
          data?.description ||
          `HTTP ${res.status} from ${base.baseUrl}`,
      };
    }
    // OpenAI-compatible success dialect has NO `ok` field — a usable reply
    // has choices (and usually a model); anything else is a bad response
    if (!data || (!data.choices && !data.model)) {
      return {
        ok: false,
        error: data?.error?.message || "The API returned an unexpected response.",
      };
    }
    return { ok: true, model: data.model || base.model, latencyMs };
  } catch (e: any) {
    return { ok: false, error: e?.message || "Network error reaching the API" };
  }
}

export async function chatJson(
  prompt: string,
  opts: { system?: string; llm?: LlmSelection | null } = {}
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
