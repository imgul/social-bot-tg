import { requireAuth } from "@/lib/auth";
import { q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const rows = await q(
    `SELECT ch.*, (SELECT COUNT(*) FROM posts p WHERE p.channel_id = ch.id) AS post_count
     FROM channels ch ORDER BY ch.created_at DESC`
  );
  return Response.json(
    rows.map((c) => ({
      id: c.id,
      chat_id: c.chat_id,
      username: c.username,
      title: c.title,
      description: c.description,
      default_language: c.default_language,
      enabled: Number(c.enabled) === 1,
      created_at: c.created_at,
      post_count: Number(c.post_count ?? 0),
    }))
  );
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  if (!body.chat_id) return Response.json({ detail: "chat_id required" }, { status: 400 });
  const dup = await q1("SELECT id FROM channels WHERE chat_id = ?", [String(body.chat_id)]);
  if (dup) return Response.json({ detail: "channel already exists" }, { status: 409 });
  const ins = await q(
    `INSERT INTO channels (chat_id, username, title, description, default_language, enabled)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    [
      String(body.chat_id),
      body.username || null,
      body.title || "",
      body.description || null,
      body.default_language || "auto",
      body.enabled === false ? 0 : 1,
    ]
  );
  return Response.json({ id: ins[0].id });
}
