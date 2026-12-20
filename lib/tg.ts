/** Telegram account integration via MTProto (GramJS): connect a user account,
 *  list its channels, import history, and sync new posts.
 *
 *  Serverless-safe: every call builds a fresh client from the persisted
 *  StringSession, does its work, and disconnects — no long-lived state.
 *  Auth/session lives in the `settings` table (never exposed by any API
 *  other than this module's own status endpoint, which omits secrets).
 */

import { getSetting, setSetting } from "./db";

const TG_AUTH_KEY = "telegram_auth"; // { api_id, api_hash, phone?, phone_code_hash?, session?, connected_at? }
const TG_FOLLOWS_KEY = "telegram_follows"; // [{ chat_id, entity_id, access_hash, title, username?, last_message_id? }]

export interface TgAuth {
  api_id?: number;
  api_hash?: string;
  phone?: string;
  phone_code_hash?: string;
  session?: string;
  connected_at?: string;
}

export interface TgFollow {
  chat_id: string;
  entity_id: number;
  access_hash: number;
  title: string;
  username?: string | null;
  last_message_id?: number;
}

export interface TgChannelInfo {
  chat_id: string;
  entity_id: number;
  access_hash: number;
  title: string;
  username: string | null;
  followed: boolean;
}

/** Bot token: settings (set from the UI) takes precedence over env. */
export async function getBotToken(): Promise<string> {
  const saved = await getSetting<string>("telegram_bot_token", "");
  return saved || (process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

export async function setBotToken(token: string): Promise<void> {
  await setSetting("telegram_bot_token", token);
}

/**
 * Webhook registration. v2 adds "message" to allowed_updates — without it
 * Telegram drops DM updates (forwards, /start) before they reach us.
 * The status endpoint re-registers once per version so existing bots self-heal.
 */
export const WEBHOOK_VERSION = "2";

/**
 * Telegram's secret_token must be 1–256 chars of [A-Za-z0-9_-]. An env var
 * with other characters would make setWebhook fail (or the route reject every
 * update) — treat invalid values as unset on BOTH sides so they stay in sync.
 */
export function webhookSecret(): string | null {
  const s = process.env.TELEGRAM_WEBHOOK_SECRET || "";
  return /^[A-Za-z0-9_-]{1,256}$/.test(s) ? s : null;
}

export async function registerWebhook(
  token: string,
  origin: string
): Promise<{ ok: boolean; error?: string }> {
  const secret = webhookSecret();
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        url: `${origin}/api/telegram/webhook`,
        ...(secret ? { secret_token: secret } : {}),
        allowed_updates: ["channel_post", "edited_channel_post", "message"],
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json();
    return data?.ok ? { ok: true } : { ok: false, error: data?.description || "Telegram rejected the webhook" };
  } catch (e: any) {
    return { ok: false, error: e?.message || "network error" };
  }
}

export async function getWebhookInfo(
  token: string
): Promise<{
  urlSet: boolean;
  pending: number;
  lastError: string | null;
  allowedUpdates: string[] | null;
} | null> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`, {
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json();
    if (!data?.ok) return null;
    const r = data.result || {};
    return {
      urlSet: !!r.url,
      pending: r.pending_update_count || 0,
      lastError: r.last_error_message || null,
      allowedUpdates: Array.isArray(r.allowed_updates) ? r.allowed_updates : null,
    };
  } catch {
    return null;
  }
}

export async function getFollows(): Promise<TgFollow[]> {
  return getSetting<TgFollow[]>(TG_FOLLOWS_KEY, []);
}

async function saveFollows(follows: TgFollow[]): Promise<void> {
  await setSetting(TG_FOLLOWS_KEY, follows);
}

export async function isAccountConnected(): Promise<boolean> {
  const auth = await getSetting<TgAuth>(TG_AUTH_KEY, {});
  return !!auth.session;
}

// ---------------------------------------------------------------- client

type GramClient = any;

async function withClient<T>(fn: (client: GramClient) => Promise<T>): Promise<T> {
  const auth = await getSetting<TgAuth>(TG_AUTH_KEY, {});
  if (!auth.session) throw new Error("Telegram account not connected");
  if (!auth.api_id || !auth.api_hash) throw new Error("Telegram API credentials missing — reconnect");

  const { TelegramClient } = await import("telegram");
  const { StringSession } = await import("telegram/sessions");
  const client = new TelegramClient(new StringSession(auth.session), auth.api_id, auth.api_hash, {
    connectionRetries: 3,
    useWSS: false,
    timeout: 20_000,
  });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.disconnect().catch(() => {});
  }
}

/** Marked chat id: channels are "-100<id>" — same format the bot webhook uses. */
function markedChannelId(entityId: number | string): string {
  return `-100${entityId}`;
}

// ---------------------------------------------------------------- auth flow

/** Step 1: send a login code to the phone. Persists pending state. */
export async function requestCode(apiId: number, apiHash: string, phone: string): Promise<void> {
  const { TelegramClient } = await import("telegram");
  const { StringSession } = await import("telegram/sessions");
  const { Api } = await import("telegram/tl");

  const client = new TelegramClient(new StringSession(""), apiId, apiHash, {
    connectionRetries: 3,
    useWSS: false,
    timeout: 20_000,
  });
  await client.connect();
  try {
    const res = await client.invoke(
      new Api.auth.SendCode({
        phoneNumber: phone.trim(),
        apiId,
        apiHash,
        settings: new Api.CodeSettings({}),
      })
    );
    await setSetting(TG_AUTH_KEY, {
      api_id: apiId,
      api_hash: apiHash,
      phone: phone.trim(),
      phone_code_hash: (res as any).phoneCodeHash,
    });
  } finally {
    await client.disconnect().catch(() => {});
  }
}

/** Step 2: confirm the code, save the persistent session string. */
export async function confirmCode(code: string): Promise<{ phone: string }> {
  const auth = await getSetting<TgAuth>(TG_AUTH_KEY, {});
  if (!auth.phone_code_hash || !auth.phone || !auth.api_id || !auth.api_hash) {
    throw new Error("No login in progress — request a code first");
  }
  const { TelegramClient } = await import("telegram");
  const { StringSession } = await import("telegram/sessions");
  const { Api } = await import("telegram/tl");

  const client = new TelegramClient(new StringSession(""), auth.api_id, auth.api_hash, {
    connectionRetries: 3,
    useWSS: false,
    timeout: 20_000,
  });
  await client.connect();
  try {
    try {
      await client.invoke(
        new Api.auth.SignIn({
          phoneNumber: auth.phone,
          phoneCodeHash: auth.phone_code_hash,
          phoneCode: code.trim().replace(/\s+/g, ""),
        })
      );
    } catch (e: any) {
      const msg = String(e?.message || e);
      if (msg.includes("SESSION_PASSWORD_NEEDED")) {
        // 2FA: GramJS client exposes checkPassword when password is known.
        throw new Error(
          "Two-factor authentication is enabled on this account. Sign in with a code after temporarily disabling 2FA in Telegram, then reconnect."
        );
      }
      if (msg.includes("PHONE_CODE_INVALID") || msg.includes("PHONE_CODE_EXPIRED")) {
        throw new Error("That code is invalid or expired — request a new one.");
      }
      throw new Error(msg.slice(0, 300));
    }
    const session = (client.session as any).save() as string;
    await setSetting(TG_AUTH_KEY, {
      api_id: auth.api_id,
      api_hash: auth.api_hash,
      phone: auth.phone,
      session,
      connected_at: new Date().toISOString(),
    });
    return { phone: auth.phone };
  } finally {
    await client.disconnect().catch(() => {});
  }
}

export async function disconnectAccount(): Promise<void> {
  await setSetting(TG_AUTH_KEY, {});
}

/** Status for the UI — never includes session/api_hash. */
export async function accountStatus(): Promise<{ connected: boolean; phone?: string; connected_at?: string }> {
  const auth = await getSetting<TgAuth>(TG_AUTH_KEY, {});
  if (!auth.session) return { connected: false };
  return { connected: true, phone: auth.phone, connected_at: auth.connected_at };
}

// ---------------------------------------------------------------- channels

/** Channels/supergroups visible to the connected account. */
export async function listAccountChannels(): Promise<TgChannelInfo[]> {
  const follows = await getFollows();
  const byChatId = new Map(follows.map((f) => [f.chat_id, f]));

  return withClient(async (client) => {
    const { Api } = await import("telegram/tl");
    const out: TgChannelInfo[] = [];
    const seen = new Set<string>();
    for await (const dialog of client.iterDialogs({ limit: 200 })) {
      const ent = dialog.entity;
      if (!(ent instanceof Api.Channel)) continue;
      const chatId = markedChannelId(Number(ent.id));
      if (seen.has(chatId)) continue;
      seen.add(chatId);
      out.push({
        chat_id: chatId,
        entity_id: Number(ent.id),
        access_hash: Number(ent.accessHash ?? 0),
        title: ent.title || dialog.name || "Channel",
        username: ent.username || null,
        followed: byChatId.has(chatId),
      });
    }
    return out;
  });
}

// ---------------------------------------------------------------- import

export interface ImportResult {
  imported: number;
  skipped: number;
  newest_id: number | null;
  oldest_id: number | null;
  next_before_id: number | null;
}

/** Import up to `limit` messages (newest first, optionally older than `before_id`). */
export async function importHistory(opts: {
  entity_id: number;
  access_hash: number;
  title?: string;
  username?: string | null;
  limit?: number;
  before_id?: number;
}): Promise<ImportResult> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 200);
  const { Api } = await import("telegram/tl");
  const input = new Api.InputChannel({ channelId: opts.entity_id as any, accessHash: opts.access_hash as any });

  const { ingestNormalizedPost } = await import("./telegram");
  const messages: any[] = [];
  await withClient(async (client) => {
    for await (const m of client.iterMessages(input, {
      limit,
      ...(opts.before_id ? { offsetId: opts.before_id } : {}),
    })) {
      messages.push(m);
    }
  });

  let imported = 0;
  let skipped = 0;
  let newest: number | null = null;
  let oldest: number | null = null;

  for (const m of messages) {
    const id = Number(m.id);
    if (newest === null || id > newest) newest = id;
    if (oldest === null || id < oldest) oldest = id;
    const text = String(m.message || "");
    if (!text.trim() && !m.media) {
      skipped++;
      continue;
    }
    try {
      await ingestNormalizedPost({
        chat_id: markedChannelId(opts.entity_id),
        chat_title: opts.title || "Telegram channel",
        username: opts.username || null,
        message_id: id,
        text,
        media: m.media ? [mediaEntry(m)] : null,
        url: opts.username ? `https://t.me/${opts.username}/${id}` : null,
      });
      imported++;
    } catch {
      skipped++;
    }
  }

  // remember newest id so future syncs don't re-import history
  const follows = await getFollows();
  const f = follows.find((x) => x.entity_id === opts.entity_id);
  if (f && newest !== null) {
    f.last_message_id = Math.max(f.last_message_id || 0, newest);
    await saveFollows(follows);
  }

  return {
    imported,
    skipped,
    newest_id: newest,
    oldest_id: oldest,
    next_before_id: oldest && oldest > 1 ? oldest : null,
  };
}

function mediaEntry(m: any): { type: string } {
  const name = m?.media?.constructor?.name || "";
  if (name.includes("Photo")) return { type: "photo" };
  if (name.includes("Document")) return { type: "document" };
  if (name.includes("Webpage")) return { type: "link" };
  return { type: "media" };
}

// ---------------------------------------------------------------- follow + sync

export async function setFollow(
  ch: { chat_id: string; entity_id: number; access_hash: number; title: string; username?: string | null },
  follow: boolean
): Promise<TgFollow[]> {
  let follows = await getFollows();
  if (follow) {
    if (!follows.some((f) => f.chat_id === ch.chat_id)) {
      follows.push({
        chat_id: ch.chat_id,
        entity_id: ch.entity_id,
        access_hash: ch.access_hash,
        title: ch.title,
        username: ch.username ?? null,
        last_message_id: 0,
      });
    }
  } else {
    follows = follows.filter((f) => f.chat_id !== ch.chat_id);
  }
  await saveFollows(follows);
  return follows;
}

export interface SyncResult {
  channels: number;
  new_posts: number;
  processed: number;
}

/** Pull messages newer than last_message_id from every followed channel,
 *  ingest them, and run the pipeline (time-budgeted for serverless). */
export async function syncFollows(budgetMs = 35_000): Promise<SyncResult> {
  const follows = await getFollows();
  if (!follows.length) return { channels: 0, new_posts: 0, processed: 0 };
  const { Api } = await import("telegram/tl");
  const { ingestNormalizedPost, processPost } = await import("./telegram");
  const deadline = Date.now() + budgetMs;
  let newPosts = 0;
  let processed = 0;

  await withClient(async (client) => {
    for (const f of follows) {
      if (Date.now() > deadline) break;
      const input = new Api.InputChannel({ channelId: f.entity_id as any, accessHash: f.access_hash as any });
      const lastId = f.last_message_id || 0;
      let maxId = lastId;
      const fresh: any[] = [];
      try {
        for await (const m of client.iterMessages(input, { limit: 25 })) {
          const id = Number(m.id);
          if (lastId === 0) {
            // first sync: mark the high-water mark only — history is an explicit import
            if (id > maxId) maxId = id;
            continue;
          }
          if (id > lastId) {
            fresh.push(m); // newest → oldest, all ids > watermark
            if (id > maxId) maxId = id;
          }
        }
      } catch {
        continue; // channel inaccessible — skip, next run retries
      }
      if (fresh.length) {
        for (const m of fresh.reverse()) {
          if (Date.now() > deadline) break;
          const text = String(m.message || "");
          if (!text.trim() && !m.media) continue;
          try {
            const postId = await ingestNormalizedPost({
              chat_id: f.chat_id,
              chat_title: f.title,
              username: f.username || null,
              message_id: Number(m.id),
              text,
              media: m.media ? [mediaEntry(m)] : null,
              url: f.username ? `https://t.me/${f.username}/${m.id}` : null,
            });
            newPosts++;
            await processPost(postId);
            processed++;
          } catch {
            /* skip individual message */
          }
        }
      }
      f.last_message_id = Math.max(lastId, maxId);
    }
    await saveFollows(follows);
  });

  return { channels: follows.length, new_posts: newPosts, processed };
}
