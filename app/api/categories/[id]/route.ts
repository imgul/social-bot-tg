import { requireAuth } from "@/lib/auth";
import { q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const existing = await q1("SELECT id FROM categories WHERE id = ?", [Number(id)]);
  if (!existing) return Response.json({ detail: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  await q("UPDATE categories SET name = ?, description = ?, color = ?, enabled = ? WHERE id = ?", [
    body.name ?? "",
    body.description || null,
    body.color || "#5b8def",
    body.enabled === false ? 0 : 1,
    Number(id),
  ]);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  await q("DELETE FROM categories WHERE id = ?", [Number(id)]);
  return Response.json({ ok: true });
}
