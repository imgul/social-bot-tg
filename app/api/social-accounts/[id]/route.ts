import { requireAuth } from "@/lib/auth";
import { parseJson, q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const existing = await q1("SELECT * FROM social_accounts WHERE id = ?", [Number(id)]);
  if (!existing) return Response.json({ detail: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  // merge config: masked placeholders (ending in …) never wipe real secrets
  let config = parseJson<Record<string, any>>(existing.config, {});
  if (body.config && typeof body.config === "object") {
    const merged = { ...config };
    for (const [k, v] of Object.entries(body.config)) {
      if (typeof v === "string" && v.endsWith("…")) continue;
      merged[k] = v;
    }
    config = merged;
  }

  await q("UPDATE social_accounts SET platform = ?, name = ?, enabled = ?, config = ? WHERE id = ?", [
    body.platform ?? existing.platform,
    body.name ?? existing.name,
    body.enabled === undefined ? existing.enabled : body.enabled ? 1 : 0,
    JSON.stringify(config),
    Number(id),
  ]);
  return Response.json({ ok: true });
}

export async function DELETE(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  await q("DELETE FROM social_accounts WHERE id = ?", [Number(id)]);
  return Response.json({ ok: true });
}
