import { requireAuth } from "@/lib/auth";
import { q } from "@/lib/db";
import { findFlow, publicFlow, saveDraft } from "@/lib/flow/store";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const row = await findFlow(Number(id));
  if (!row) return Response.json({ error: "Workflow not found." }, { status: 404 });
  const executions = await q(
    "SELECT id, flow_version, status, error, started_at, finished_at, updated_at FROM flow_executions WHERE flow_id = ? ORDER BY id DESC LIMIT 20",
    [Number(id)]
  );
  return Response.json({ ...publicFlow(row), executions });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  const saved = await saveDraft(Number(id), body);
  if (saved.status !== 200) return Response.json({ error: saved.error }, { status: saved.status });
  return Response.json({ flow: publicFlow(saved.row), issues: saved.issues });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const row = await findFlow(Number(id));
  if (!row) return Response.json({ error: "Workflow not found." }, { status: 404 });
  await q("DELETE FROM flows WHERE id = ?", [Number(id)]);
  return Response.json({ ok: true });
}
