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
  return {
    value: {
      name,
      enabled: body.enabled !== false,
      priority: Number(body.priority) || 0,
      channel_ids: ints(body.channel_ids),
      category_ids: ints(body.category_ids),
      stages,
      platforms,
      instructions: String(body.instructions || "").slice(0, 4000),
    },
  };
}
