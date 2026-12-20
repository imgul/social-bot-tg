import { requireAuth } from "@/lib/auth";
import { nowIso, parseJson, q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const p = await q1("SELECT filter_verdict FROM posts WHERE id = ?", [Number(id)]);
  if (!p) return Response.json({ detail: "not found" }, { status: 404 });
  const verdict = { ...parseJson<Record<string, any>>(p.filter_verdict, {}), keep: false, reason: "Rejected by admin" };
  await q("UPDATE posts SET status = 'filtered', filter_verdict = ?, updated_at = ? WHERE id = ?", [
    JSON.stringify(verdict), nowIso(), Number(id),
  ]);
  return Response.json({ ok: true });
}
