/** Telegram ingestion: webhook-based (works on Vercel serverless) + helpers. */

import { nowIso, q, q1 } from "./db";

export interface NormalizedPost {
  chat_id: string;
  chat_title: string;
  username: string | null;
  message_id: number;
  text: string;
  media: Array<{ type: string; file_id?: string; caption?: string }> | null;
  url: string | null;
  description?: string | null;
}

/** Extract a normalized post from a Telegram webhook update. */
export function extractPost(update: any): NormalizedPost | null {
  let msg = update?.channel_post || update?.edited_channel_post;
  let origin: any = null;

  // DM forwards: a user relays a channel post to the bot — attribute it to the
  // origin channel so the (channel_id, message_id) dedupe matches the native path.
  if (!msg && update?.message) {
    const m = update.message;
    const fo = m.forward_origin;
    if (fo?.type === "channel" && fo.chat) {
      origin = { chat: fo.chat, message_id: fo.message_id ?? m.message_id };
      msg = m;
    } else if (m.forward_from_chat && m.forward_from_message_id != null) {
      // legacy Bot API fields
      origin = { chat: m.forward_from_chat, message_id: m.forward_from_message_id };
      msg = m;
    } else {
      return null; // plain DM or non-channel forward — nothing to ingest
    }
  }
  if (!msg) return null;
  const chat = (origin?.chat || msg.chat) || {};
  const messageId: number = origin ? origin.message_id || 0 : msg.message_id || 0;
  let text: string = msg.text || msg.caption || "";
  const entities = msg.entities || msg.caption_entities || [];

  if (entities?.length && text) {
    const chars = [...text];
    const urlEnts = entities
      .filter((e: any) => e.type === "url")
      .sort((a: any, b: any) => (b.offset || 0) - (a.offset || 0));
    for (const ent of urlEnts) {
      const off = ent.offset || 0;
      const len = ent.length || 0;
      const url = text.slice(off, off + len);
      if (url && !url.startsWith("http")) {
        chars.splice(off, len, ...[`https://${url}`]);
      }
    }
    text = chars.join("");
  }

  const media: NormalizedPost["media"] = [];
  if (msg.photo) media.push({ type: "photo", file_id: msg.photo[msg.photo.length - 1]?.file_id, caption: msg.caption || "" });
  for (const kind of ["video", "document", "animation", "audio", "voice", "sticker"]) {
    if (msg[kind]) media.push({ type: kind, file_id: msg[kind].file_id, caption: msg.caption || "" });
  }
  if (msg.video_note) media.push({ type: "video_note", file_id: msg.video_note.file_id, caption: "" });

  const username = chat.username ? String(chat.username).replace(/^@/, "") : null;
  const chatId = String(chat.id ?? "");
  // private channels have no username — t.me/c/<internal-id>/<msg> still resolves for members
  const fallbackUrl =
    chatId.startsWith("-100") && messageId
      ? `https://t.me/c/${chatId.slice(4)}/${messageId}`
      : null;
  return {
    chat_id: chatId,
    chat_title: chat.title || username || "Unknown channel",
    username,
    message_id: messageId,
    text,
    media: media.length ? media : null,
    url: username ? `https://t.me/${username}/${messageId}` : fallbackUrl,
  };
}

/** Persist a normalized post (upsert channel, dedupe post). Returns post id. */
export async function ingestNormalizedPost(data: NormalizedPost): Promise<number> {
  const existingChannel = await q1("SELECT * FROM channels WHERE chat_id = ?", [data.chat_id]);
  let channelId: number;
  if (existingChannel) {
    channelId = existingChannel.id;
    if (data.username && !existingChannel.username) {
      await q("UPDATE channels SET username = ? WHERE id = ?", [data.username, channelId]);
    }
    if (data.description && !existingChannel.description) {
      await q("UPDATE channels SET description = ? WHERE id = ?", [data.description, channelId]);
    }
  } else {
    const ins = await q(
      "INSERT INTO channels (chat_id, username, title, description, default_language) VALUES (?, ?, ?, ?, 'auto') RETURNING id",
      [data.chat_id, data.username, data.chat_title, data.description ?? null]
    );
    channelId = ins[0].id;
  }

  const dup = await q1("SELECT id FROM posts WHERE channel_id = ? AND telegram_message_id = ?", [
    channelId, data.message_id,
  ]);
  if (dup) return dup.id;

  const ins = await q(
    `INSERT INTO posts (channel_id, telegram_message_id, telegram_url, raw_text, media, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'new', ?, ?) RETURNING id`,
    [
      channelId, data.message_id, data.url, data.text,
      data.media ? JSON.stringify(data.media) : null,
      nowIso(), nowIso(),
    ]
  );
  return ins[0].id;
}

/** Fire-and-forget pipeline run (safe on serverless: awaited by caller). */
export async function processPost(postId: number): Promise<void> {
  // Active graph workflows take precedence; otherwise the legacy plan-driven
  // pipeline runs (routing failure → legacy, never drop the post).
  try {
    const { processPostViaFlows } = await import("./flow/execute");
    if (await processPostViaFlows(postId)) return;
  } catch (e) {
    console.error("flow routing failed, falling back to legacy pipeline", e);
  }
  const { runPipeline } = await import("./pipeline/runner");
  await runPipeline(postId);
}

/** Optional long-poll loop for local dev (webhook is used in production). */
export async function sendTelegramMessage(chatId: string, text: string, token?: string): Promise<any> {
  const t = token || process.env.TELEGRAM_BOT_TOKEN;
  if (!t) throw new Error("no bot token");
  const res = await fetch(`https://api.telegram.org/bot${t}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(30_000),
  });
  return res.json();
}
