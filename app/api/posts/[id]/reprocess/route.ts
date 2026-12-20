import { requireAuth } from "@/lib/auth";
import { q, q1, nowIso } from "@/lib/db";
import { processPost } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const p = await q1("SELECT id FROM posts WHERE id = ?", [Number(id)]);
  if (!p) return Response.json({ detail: "not found" }, { status: 404 });
  await q("UPDATE posts SET status = 'new', error = NULL, updated_at = ? WHERE id = ? AND status NOT IN ('approved', 'published')", [nowIso(), Number(id)]);
  await processPost(Number(id));
  const after = await q1("SELECT status FROM posts WHERE id = ?", [Number(id)]);
  return Response.json({ ok: true, status: after?.status });
}
