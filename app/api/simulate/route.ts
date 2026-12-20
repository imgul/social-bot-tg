import { requireAuth } from "@/lib/auth";
import { ingestNormalizedPost, processPost } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const text = String(body.text || "").trim();
  if (!text) return Response.json({ detail: "text required" }, { status: 400 });

  const username = String(body.username || "demo_channel");
  const postId = await ingestNormalizedPost({
    chat_id: `-100demo${Math.abs(hashStr(username)) % 10 ** 10}`,
    chat_title: String(body.channel || "Demo Channel"),
    username,
    message_id: Math.floor(Date.now() / 1000) % 1_000_000,
    text,
    media: null,
    url: null,
    description: body.description || null,
  });

  await processPost(postId);
  const { q1 } = await import("@/lib/db");
  const p = await q1("SELECT status FROM posts WHERE id = ?", [postId]);
  return Response.json({ id: postId, status: p?.status });
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return h;
}
