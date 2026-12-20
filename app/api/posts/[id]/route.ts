import { requireAuth } from "@/lib/auth";
import { parseJson, q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const p = await q1(
    `SELECT p.*, c.title AS channel_title, c.username AS channel_username
     FROM posts p LEFT JOIN channels c ON c.id = p.channel_id WHERE p.id = ?`,
    [Number(id)]
  );
  if (!p) return Response.json({ detail: "not found" }, { status: 404 });

  const deliveries = await q("SELECT * FROM deliveries WHERE post_id = ? ORDER BY created_at DESC", [p.id]);

  return Response.json({
    id: p.id,
    channel: p.channel_id
      ? { id: p.channel_id, title: p.channel_title, username: p.channel_username }
      : null,
    telegram_message_id: p.telegram_message_id,
    telegram_url: p.telegram_url,
    raw_text: p.raw_text,
    media: parseJson(p.media, null),
    status: p.status,
    source_language: p.source_language,
    target_language: p.target_language,
    filter_verdict: parseJson(p.filter_verdict, null),
    category: p.category,
    category_confidence: p.category_confidence,
    tags: parseJson(p.tags, []),
    translated_text: p.translated_text,
    rewritten_text: p.rewritten_text,
    title: p.title,
    summary: p.summary,
    generated: parseJson(p.generated, null),
    error: p.error,
    created_at: p.created_at,
    deliveries: deliveries.map((d) => ({
      id: d.id,
      platform: d.platform,
      status: d.status,
      external_id: d.external_id,
      error: d.error,
      sent_at: d.sent_at,
    })),
  });
}

export async function PATCH(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const existing = await q1("SELECT id FROM posts WHERE id = ?", [Number(id)]);
  if (!existing) return Response.json({ detail: "not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));

  const fields: string[] = [];
  const values: any[] = [];
  const set = (col: string, val: any) => {
    fields.push(`${col} = ?`);
    values.push(val);
  };
  if (body.title !== undefined) set("title", body.title);
  if (body.summary !== undefined) set("summary", body.summary);
  if (body.rewritten_text !== undefined) set("rewritten_text", body.rewritten_text);
  if (body.translated_text !== undefined) set("translated_text", body.translated_text);
  if (body.category !== undefined) set("category", body.category);
  if (body.tags !== undefined) set("tags", JSON.stringify(body.tags));
  if (body.generated !== undefined) set("generated", JSON.stringify(body.generated));
  if (!fields.length) return Response.json({ ok: true });
  set("updated_at", new Date().toISOString());
  await q(`UPDATE posts SET ${fields.join(", ")} WHERE id = ?`, [...values, Number(id)]);
  return Response.json({ ok: true });
}
