import { requireAuth } from "@/lib/auth";
import { q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const existing = await q1("SELECT id FROM channels WHERE id = ?", [Number(id)]);
  if (!existing) return Response.json({ detail: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  await q(
    `UPDATE channels SET chat_id = ?, username = ?, title = ?, description = ?, default_language = ?, enabled = ? WHERE id = ?`,
    [
      body.chat_id ?? "",
      body.username ?? null,
      body.title ?? "",
      body.description ?? null,
      body.default_language || "auto",
      body.enabled === false ? 0 : 1,
      Number(id),
    ]
  );
  return Response.json({ ok: true });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  await q("DELETE FROM channels WHERE id = ?", [Number(id)]);
  return Response.json({ ok: true });
}
