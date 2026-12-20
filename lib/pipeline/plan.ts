/** Pure planning logic for routing automations — no I/O, unit-tested. */

export type Automation = {
  id: number;
  name?: string;
  enabled: boolean;
  priority: number;
  channel_ids: number[];
  category_ids: number[];
  stages: string[];
  platforms: string[];
  stage_config?: Record<string, { prompt?: string; target_language?: string }>;
  instructions?: string;
};

export const STAGE_KEYS = ["filter", "categorize", "translate", "rewrite", "generate"] as const;
export const CONTENT_PLATFORMS = [
  "blog",
  "x",
  "linkedin",
  "whatsapp",
  "instagram",
  "facebook",
] as const;

/** Automations matching a post: enabled → channel scope → category scope.
 *  Empty channel_ids/category_ids = wildcard. Highest priority first. */
export function selectAutomations(
  autos: Automation[],
  channelId: number,
  categoryId: number | null
): Automation[] {
  return autos
    .filter((a) => a.enabled)
    .filter((a) => a.channel_ids.length === 0 || a.channel_ids.includes(channelId))
    .filter(
      (a) =>
        a.category_ids.length === 0 ||
        (categoryId != null && a.category_ids.includes(categoryId))
    )
    .sort((x, y) => y.priority - x.priority || x.id - y.id);
}

/** Channel-scope matches only (category unknown until categorize runs). */
export function channelMatches(autos: Automation[], channelId: number): Automation[] {
  return autos
    .filter((a) => a.enabled)
    .filter((a) => a.channel_ids.length === 0 || a.channel_ids.includes(channelId))
    .sort((x, y) => y.priority - x.priority || x.id - y.id);
}

/** Merge matched workflows into one execution plan.
 *  - stages: priority order, duplicates dropped (first occurrence wins)
 *  - platforms: union; an empty (wildcard) list pulls in the defaults
 *  - instructions: concatenated top-to-bottom */
export function mergePlans(
  matched: Automation[],
  defaultPlatforms: string[]
): {
  stages: string[];
  platforms: string[];
  instructions: string;
  config: Record<string, { prompt?: string; target_language?: string }>;
} {
  const stages: string[] = [];
  for (const a of matched) {
    for (const k of a.stages) {
      if ((STAGE_KEYS as readonly string[]).includes(k) && !stages.includes(k)) stages.push(k);
    }
  }

  const platforms: string[] = [];
  let wildcard = false;
  for (const a of matched) {
    if (a.platforms.length === 0) wildcard = true;
    for (const p of a.platforms) {
      if ((CONTENT_PLATFORMS as readonly string[]).includes(p) && !platforms.includes(p)) {
        platforms.push(p);
      }
    }
  }
  if (wildcard) {
    for (const p of defaultPlatforms) {
      if ((CONTENT_PLATFORMS as readonly string[]).includes(p) && !platforms.includes(p)) {
        platforms.push(p);
      }
    }
  }

  const instructions = matched
    .map((a) => (a.instructions || "").trim())
    .filter(Boolean)
    .join("\n\n");

  // per-node customization: highest-priority workflow wins per stage
  const config: Record<string, { prompt?: string; target_language?: string }> = {};
  for (const a of matched) {
    for (const [k, v] of Object.entries(a.stage_config || {})) {
      if (!config[k] && v && typeof v === "object") config[k] = v;
    }
  }

  return { stages, platforms, instructions, config };
}
