import { requireAuth } from "@/lib/auth";
import { q1 } from "@/lib/db";
import { runPipeline } from "@/lib/pipeline/runner";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const p = await q1("SELECT id FROM posts WHERE id = ?", [Number(id)]);
  if (!p) return Response.json({ detail: "not found" }, { status: 404 });
  await runPipeline(Number(id));
  const after = await q1("SELECT status FROM posts WHERE id = ?", [Number(id)]);
  return Response.json({ ok: true, status: after?.status });
}
