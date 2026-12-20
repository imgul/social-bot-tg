/** Import message history from a channel of the connected Telegram account. */

import { requireAuth } from "@/lib/auth";
import { importHistory } from "@/lib/tg";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const entityId = Number(body.entity_id);
  const accessHash = Number(body.access_hash);
  if (!entityId || !accessHash) {
    return Response.json({ error: "Missing channel reference" }, { status: 400 });
  }
  try {
    const result = await importHistory({
      entity_id: entityId,
      access_hash: accessHash,
      title: body.title ? String(body.title) : undefined,
      username: body.username ? String(body.username).replace(/^@/, "") : null,
      limit: body.limit ? Number(body.limit) : 100,
      before_id: body.before_id ? Number(body.before_id) : undefined,
    });
    return Response.json(result);
  } catch (e: any) {
    return Response.json({ error: String(e?.message || e).slice(0, 400) }, { status: 400 });
  }
}
