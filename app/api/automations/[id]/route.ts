/** Routing automation: update + delete. */

import { requireAuth } from "@/lib/auth";
import { nowIso, q, q1 } from "@/lib/db";
import { serialize, validate } from "@/lib/automations";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const existing = await q1("SELECT id FROM automations WHERE id = ?", [Number(id)]);
  if (!existing) return Response.json({ detail: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const { error, value } = validate(body);
  if (error) return Response.json({ detail: error }, { status: 400 });
  await q(
    `UPDATE automations SET name = ?, enabled = ?, priority = ?, channel_ids = ?, category_ids = ?,
       stages = ?, platforms = ?, stage_config = ?, instructions = ?, updated_at = ? WHERE id = ?`,
    [
      value!.name,
      value!.enabled ? 1 : 0,
      value!.priority,
      JSON.stringify(value!.channel_ids),
      JSON.stringify(value!.category_ids),
      JSON.stringify(value!.stages),
      JSON.stringify(value!.platforms),
      JSON.stringify(value!.stage_config),
      value!.instructions,
      nowIso(),
      Number(id),
    ]
  );
  const row = await q1("SELECT * FROM automations WHERE id = ?", [Number(id)]);
  return Response.json(serialize(row));
}

export async function DELETE(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  await q("DELETE FROM automations WHERE id = ?", [Number(id)]);
  return Response.json({ ok: true });
}
