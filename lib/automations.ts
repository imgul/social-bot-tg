/** Routing automation row (de)serialization + validation. */

import { parseJson } from "./db";
import { CONTENT_PLATFORMS, STAGE_KEYS } from "./pipeline/plan";

export function serialize(r: any) {
  return {
    id: Number(r.id),
    name: r.name,
    enabled: Number(r.enabled) === 1,
    priority: Number(r.priority) || 0,
    channel_ids: parseJson<number[]>(r.channel_ids, []),
    category_ids: parseJson<number[]>(r.category_ids, []),
    stages: parseJson<string[]>(r.stages, []),
    platforms: parseJson<string[]>(r.platforms, []),
    stage_config: parseJson<Record<string, any>>(r.stage_config, {}),
    instructions: r.instructions || "",
  };
}

export function validate(body: any): { error?: string; value?: Record<string, any> } {
  const name = String(body.name || "").trim();
  if (!name) return { error: "name is required" };
  const stages = Array.isArray(body.stages) ? body.stages.map(String) : [];
  for (const s of stages) {
    if (!(STAGE_KEYS as readonly string[]).includes(s)) return { error: `unknown stage: ${s}` };
  }
  if (new Set(stages).size !== stages.length) return { error: "duplicate stages" };
  const platforms = Array.isArray(body.platforms) ? body.platforms.map(String) : [];
  for (const p of platforms) {
    if (!(CONTENT_PLATFORMS as readonly string[]).includes(p)) {
      return { error: `unknown platform: ${p}` };
    }
  }
  const ints = (v: any): number[] =>
    Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  // per-node customization, whitelisted by stage key and field
  const rawCfg = body.stage_config && typeof body.stage_config === "object" ? body.stage_config : {};
  const stage_config: Record<string, any> = {};
  for (const k of STAGE_KEYS) {
    const v = rawCfg[k];
    if (v && typeof v === "object") {
      const entry: any = {};
      if (typeof v.prompt === "string" && v.prompt.trim()) entry.prompt = v.prompt.trim().slice(0, 2000);
      if (typeof v.target_language === "string" && v.target_language.trim()) {
        entry.target_language = v.target_language.trim().slice(0, 40);
      }
      if (Object.keys(entry).length > 0) stage_config[k] = entry;
    }
  }
  return {
    value: {
      name,
      enabled: body.enabled !== false,
      priority: Number(body.priority) || 0,
      channel_ids: ints(body.channel_ids),
      category_ids: ints(body.category_ids),
      stages,
      platforms,
      stage_config,
      instructions: String(body.instructions || "").slice(0, 4000),
    },
  };
}
