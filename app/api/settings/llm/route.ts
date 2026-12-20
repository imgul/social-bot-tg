/** LLM model connection: read/save settings (key never returned) + test. */

import { requireAuth } from "@/lib/auth";
import { getSetting, setSetting } from "@/lib/db";
import { invalidateLlmConfig, llmStatus, testLlm, type LlmCfg } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function masked() {
  const s = await getSetting<any>("llm_settings", null);
  const status = await llmStatus();
  return {
    form: {
      base_url: s?.base_url || "",
      model: s?.model || "",
      temperature: typeof s?.temperature === "number" ? s.temperature : null,
      api_key_set: Boolean(s?.api_key),
    },
    ...status, // available, model (resolved), source
  };
}

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  return Response.json(await masked());
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));

  try {
    if (body.action === "test") {
      // test either the unsaved form values or the stored config
      let draft: Partial<LlmCfg> | undefined;
      if (body.draft) {
        draft = {
          baseUrl: String(body.draft.base_url || "").trim() || undefined,
          apiKey: String(body.draft.api_key || "").trim() || undefined,
          model: String(body.draft.model || "").trim() || undefined,
          temperature: typeof body.draft.temperature === "number" ? body.draft.temperature : undefined,
        };
        if (!draft.apiKey) {
          // blank key field = test against the stored key
          const s = await getSetting<any>("llm_settings", {});
          draft.apiKey = s?.api_key || undefined;
        }
      }
      return Response.json(await testLlm(draft));
    }

    // save — an empty api_key keeps the stored one
    const prev = await getSetting<any>("llm_settings", {});
    const next: any = {
      base_url: String(body.base_url || "").trim(),
      model: String(body.model || "").trim(),
      temperature:
        typeof body.temperature === "number" && body.temperature >= 0 && body.temperature <= 2
          ? body.temperature
          : prev.temperature ?? 0.4,
    };
    const key = String(body.api_key || "").trim();
    if (body.clear_key) next.api_key = "";
    else if (key) next.api_key = key;
    else if (prev.api_key) next.api_key = prev.api_key;
    await setSetting("llm_settings", next);
    invalidateLlmConfig();
    return Response.json(await masked());
  } catch (e: any) {
    return Response.json({ detail: e?.message || "Save failed" }, { status: 400 });
  }
}
