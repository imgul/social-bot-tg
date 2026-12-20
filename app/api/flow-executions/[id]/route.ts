import { requireAuth } from "@/lib/auth";
import { parseJson, q, q1 } from "@/lib/db";
import { completeFlowPost, runFlowExecution } from "@/lib/flow/execute";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const exec = await q1("SELECT * FROM flow_executions WHERE id = ?", [Number(id)]);
  if (!exec) return Response.json({ error: "Execution not found." }, { status: 404 });
  const nodes = await q("SELECT * FROM flow_node_executions WHERE execution_id = ? ORDER BY id", [Number(id)]);
  return Response.json({
    execution: {
      id: Number(exec.id), flow_id: Number(exec.flow_id), flow_version: Number(exec.flow_version),
      status: exec.status, trigger: parseJson(exec.trigger_data, {}), context: parseJson(exec.context, {}),
      result: parseJson(exec.result, null), error: exec.error, started_at: exec.started_at,
      finished_at: exec.finished_at, updated_at: exec.updated_at,
    },
    nodes: nodes.map((n) => ({
      id: n.node_id, type: n.node_type, status: n.status, input: parseJson(n.input, null),
      output: parseJson(n.output, null), error: n.error, started_at: n.started_at,
      finished_at: n.finished_at, duration_ms: n.duration_ms,
    })),
  });
}

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const exec = await q1("SELECT status FROM flow_executions WHERE id = ?", [Number(id)]);
  if (!exec) return Response.json({ error: "Execution not found." }, { status: 404 });
  if (!['queued', 'running'].includes(String(exec.status))) {
    return Response.json({ error: `Cannot resume execution in ${exec.status} state.` }, { status: 409 });
  }
  const result = await runFlowExecution(Number(id), { budgetMs: 45_000 });
  await completeFlowPost(Number(id), result.status, result.error);
  return Response.json({ execution_id: Number(id), ...result });
}
