/** Routing automations: list + create. */

import { requireAuth } from "@/lib/auth";
import { nowIso, q } from "@/lib/db";
import { serialize, validate } from "@/lib/automations";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const rows = await q("SELECT * FROM automations ORDER BY priority DESC, id ASC");
  return Response.json(rows.map(serialize));
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const { error, value } = validate(body);
  if (error) return Response.json({ detail: error }, { status: 400 });
  const now = nowIso();
  const ins = await q(
    `INSERT INTO automations (name, enabled, priority, channel_ids, category_ids, stages, platforms, stage_config, instructions, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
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
      now,
      now,
    ]
  );
  return Response.json({ id: ins[0].id });
}
