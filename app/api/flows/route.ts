import { requireAuth } from "@/lib/auth";
import { nowIso, q } from "@/lib/db";
import { parseFlowDefinition, publicFlow } from "@/lib/flow/store";
import { validateFlow } from "@/lib/flow/validate";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const rows = await q(`
    SELECT f.*,
      (SELECT e.id FROM flow_executions e WHERE e.flow_id = f.id ORDER BY e.id DESC LIMIT 1) AS last_execution_id,
      (SELECT e.status FROM flow_executions e WHERE e.flow_id = f.id ORDER BY e.id DESC LIMIT 1) AS last_execution_status,
      (SELECT e.started_at FROM flow_executions e WHERE e.flow_id = f.id ORDER BY e.id DESC LIMIT 1) AS last_execution_started_at
    FROM flows f ORDER BY f.updated_at DESC, f.id DESC
  `);
  return Response.json(rows.map((row) => ({
    ...publicFlow(row),
    last_execution: row.last_execution_id
      ? { id: Number(row.last_execution_id), status: row.last_execution_status, started_at: row.last_execution_started_at }
      : null,
  })));
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "Untitled workflow";
  const definition = body.definition === undefined ? { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } } : parseFlowDefinition(body.definition);
  if (!definition) return Response.json({ error: "Workflow graph is invalid or too large." }, { status: 400 });
  const settings = body.settings && typeof body.settings === "object" ? body.settings : {};
  const trigger = definition.nodes.find((n) => ["manual_trigger", "telegram_channel_trigger"].includes(n.type));
  const now = nowIso();
  const rows = await q(
    `INSERT INTO flows (name, status, enabled, version, priority, trigger_type, trigger_channels, definition, settings, created_at, updated_at)
     VALUES (?, 'draft', 1, 1, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    [name || "Untitled workflow", Math.max(-1000, Math.min(1000, Math.trunc(Number(body.priority) || 0))), trigger?.type || "manual", JSON.stringify(trigger?.config?.channels || []), JSON.stringify(definition), JSON.stringify(settings), now, now]
  );
  return Response.json({ id: rows[0].id, issues: validateFlow(definition) }, { status: 201 });
}
