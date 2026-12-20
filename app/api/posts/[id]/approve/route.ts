import { requireAuth } from "@/lib/auth";
import { nowIso, q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const p = await q1("SELECT status FROM posts WHERE id = ?", [Number(id)]);
  if (!p) return Response.json({ detail: "not found" }, { status: 404 });
  if (p.status === "filtered") return Response.json({ detail: "cannot approve a filtered post" }, { status: 400 });
  await q("UPDATE posts SET status = 'approved', updated_at = ? WHERE id = ?", [nowIso(), Number(id)]);
  return Response.json({ ok: true });
}
