import { nowIso, parseJson, q, q1 } from "../db";
import { validateFlow, type FlowDefinition } from "./validate";

export const MAX_FLOW_NODES = 100;
export const MAX_FLOW_EDGES = 500;
export const MAX_FLOW_BYTES = 512_000;

export function parseFlowDefinition(value: unknown): FlowDefinition | null {
  if (!value || typeof value !== "object") return null;
  const def = value as FlowDefinition;
  if (!Array.isArray(def.nodes) || !Array.isArray(def.edges)) return null;
  if (def.nodes.length > MAX_FLOW_NODES || def.edges.length > MAX_FLOW_EDGES) return null;
  if (Buffer.byteLength(JSON.stringify(def), "utf8") > MAX_FLOW_BYTES) return null;
  return def;
}

export function publicFlow(row: any) {
  return {
    id: Number(row.id),
    name: row.name,
    status: row.status,
    enabled: Boolean(row.enabled),
    version: Number(row.version || 1),
    priority: Number(row.priority || 0),
    active_priority: Number(row.active_priority || 0),
    trigger_type: row.trigger_type,
    trigger_channels: parseJson(row.trigger_channels, []),
    definition: parseJson(row.definition, { nodes: [], edges: [] }),
    active_definition: row.active_definition
      ? parseJson(row.active_definition, null)
      : null,
    settings: parseJson(row.settings, {}),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function findFlow(id: number) {
  return q1("SELECT * FROM flows WHERE id = ?", [id]);
}

export async function saveDraft(id: number, body: any) {
  const existing = await findFlow(id);
  if (!existing) return { status: 404 as const, error: "Workflow not found." };
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : String(existing.name);
  if (!name) return { status: 400 as const, error: "Workflow name is required." };
  const current = parseJson(existing.definition, { nodes: [], edges: [] });
  const def = body.definition === undefined ? current : parseFlowDefinition(body.definition);
  if (!def) return { status: 400 as const, error: "Workflow graph is invalid or exceeds size limits." };
  const settings = body.settings && typeof body.settings === "object" ? body.settings : parseJson(existing.settings, {});
  const priority = Number.isFinite(Number(body.priority)) ? Math.max(-1000, Math.min(1000, Math.trunc(Number(body.priority)))) : Number(existing.priority || 0);
  const trigger = def.nodes.find((n: any) => ["manual_trigger", "telegram_channel_trigger"].includes(n?.type));
  const now = nowIso();
  await q(
    `UPDATE flows SET name = ?, definition = ?, settings = ?, priority = ?, trigger_type = ?, trigger_channels = ?, updated_at = ?
     WHERE id = ?`,
    [
      name,
      JSON.stringify(def),
      JSON.stringify(settings),
      priority,
      trigger?.type || "manual",
      JSON.stringify(trigger?.config?.channels || []),
      now,
      id,
    ]
  );
  return { status: 200 as const, row: await findFlow(id), issues: validateFlow(def) };
}

export async function setFlowActive(id: number, active: boolean) {
  const row = await findFlow(id);
  if (!row) return { status: 404 as const, error: "Workflow not found." };
  if (active) {
    const def = parseJson<FlowDefinition>(row.definition, { nodes: [], edges: [] });
    const issues = validateFlow(def);
    const errors = issues.filter((i) => i.severity === "error");
    if (errors.length) {
      return {
        status: 400 as const,
        error: "Fix validation errors before activating.",
        issues,
      };
    }
    const now = nowIso();
    await q(
      `UPDATE flows SET active_definition = ?, active_priority = priority, activated_at = ?, version = version + 1,
         status = 'active', enabled = 1, updated_at = ? WHERE id = ?`,
      [JSON.stringify(def), now, now, id]
    );
  } else {
    await q("UPDATE flows SET enabled = 0, status = 'draft', updated_at = ? WHERE id = ?", [nowIso(), id]);
  }
  return { status: 200 as const, row: await findFlow(id) };
}
