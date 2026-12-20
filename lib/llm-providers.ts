/** OpenAI-compatible provider presets shared by the Workflow Studio and server client. */
export type LlmProvider = { id: string; label: string; baseUrl: string; defaultModel: string };

export const LLM_PROVIDERS: LlmProvider[] = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", defaultModel: "gpt-4o-mini" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", defaultModel: "openai/gpt-4o-mini" },
  { id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1", defaultModel: "llama-3.3-70b-versatile" },
  { id: "deepseek", label: "DeepSeek", baseUrl: "https://api.deepseek.com/v1", defaultModel: "deepseek-chat" },
  { id: "gemini", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", defaultModel: "gemini-2.5-flash" },
  { id: "ollama", label: "Ollama (local)", baseUrl: "http://localhost:11434/v1", defaultModel: "llama3.2" },
  { id: "custom", label: "Custom OpenAI-compatible", baseUrl: "", defaultModel: "" },
];

export type LlmSelection = { provider?: string; model?: string; base_url?: string };

export function providerById(id: string): LlmProvider | undefined {
  return LLM_PROVIDERS.find((provider) => provider.id === id);
}

/** Resolves only the provider/model override; credentials remain in app settings. */
function cleanSelection(value?: LlmSelection | null): LlmSelection {
  if (!value || typeof value !== "object") return {};
  return {
    provider: typeof value.provider === "string" ? value.provider.trim().slice(0, 40) : "",
    model: typeof value.model === "string" ? value.model.trim().slice(0, 200) : "",
    base_url: typeof value.base_url === "string" ? value.base_url.trim().slice(0, 500) : "",
  };
}

/** Apply per-node fields over workflow defaults without accidentally reusing another provider's model. */
export function mergeLlmSelections(workflow?: LlmSelection | null, node?: LlmSelection | null): LlmSelection | null {
  const base = cleanSelection(workflow);
  const override = cleanSelection(node);
  const hasBase = Boolean(base.provider || base.model || base.base_url);
  const hasOverride = Boolean(override.provider || override.model || override.base_url);
  if (!hasOverride) return hasBase ? base : null;
  const merged = { ...base };
  if (override.provider && override.provider !== base.provider) {
    merged.provider = override.provider;
    merged.model = override.model || "";
    // Don't carry a custom endpoint across providers; a new custom provider must be explicit.
    merged.base_url = override.base_url || "";
  } else {
    if (override.provider) merged.provider = override.provider;
    if (override.model) merged.model = override.model;
    if (override.base_url) merged.base_url = override.base_url;
  }
  return merged;
}

export function resolveLlmSelection(selection?: LlmSelection | null): { baseUrl?: string; model?: string } {
  if (!selection) return {};
  const provider = typeof selection.provider === "string" ? selection.provider : "";
  const preset = provider ? providerById(provider) : undefined;
  const baseUrl = String(selection.base_url || preset?.baseUrl || "").trim().replace(/\/+$/, "");
  const model = String(selection.model || preset?.defaultModel || "").trim();
  return {
    ...(baseUrl ? { baseUrl } : {}),
    ...(model ? { model } : {}),
  };
}
