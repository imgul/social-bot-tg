/** Channels visible to the connected Telegram account, merged with follow state.
 *  GET  — list account channels.
 *  POST — follow / unfollow a channel (drives the daily/manual sync).
 */

import { requireAuth } from "@/lib/auth";
import { listAccountChannels, setFollow } from "@/lib/tg";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  try {
    const channels = await listAccountChannels();
    return Response.json({ channels });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || e).slice(0, 400) }, { status: 400 });
  }
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  try {
    const ch = body.channel || {};
    const entityId = Number(ch.entity_id);
    const accessHash = Number(ch.access_hash);
    const chatId = String(ch.chat_id || "");
    if (!chatId || !entityId || !accessHash) throw new Error("Missing channel reference");
    const follows = await setFollow(
      {
        chat_id: chatId,
        entity_id: entityId,
        access_hash: accessHash,
        title: String(ch.title || "Channel"),
        username: ch.username || null,
      },
      String(body.action) !== "unfollow"
    );
    return Response.json({ ok: true, follows: follows.length });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || e).slice(0, 400) }, { status: 400 });
  }
}
