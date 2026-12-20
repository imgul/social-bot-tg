/** Telegram connection management: account login flow + bot token. */

import { requireAuth } from "@/lib/auth";
import { getSetting, setSetting } from "@/lib/db";
import {
  accountStatus,
  confirmCode,
  disconnectAccount,
  getBotToken,
  getWebhookInfo,
  WEBHOOK_VERSION,
  requestCode,
  registerWebhook,
  setBotToken,
} from "@/lib/tg";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const [account, botToken] = await Promise.all([accountStatus(), getBotToken()]);
  let bot: { connected: boolean; username?: string } = { connected: !!botToken };
  let webhook: {
    urlSet: boolean;
    pending: number;
    lastError: string | null;
    allowedUpdates: string[] | null;
  } | null = null;
  let webhookSyncError = "";
  if (botToken) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
        signal: AbortSignal.timeout(10_000),
      });
      const data = await res.json();
      bot = { connected: !!data?.ok, username: data?.result?.username };
    } catch {
      bot = { connected: false };
    }
    if (bot.connected) {
      // self-heal: re-register once per webhook version (v2 adds "message"
      // to allowed_updates so DM forwards actually get delivered)
      const version = await getSetting<string>("telegram_webhook_version", "");
      if (version !== WEBHOOK_VERSION) {
        const origin = new URL(req.url).origin;
        const r = await registerWebhook(botToken, origin);
        if (r.ok) {
          await setSetting("telegram_webhook_version", WEBHOOK_VERSION);
          await setSetting("telegram_webhook_sync_error", "");
        } else {
          webhookSyncError = r.error || "unknown error";
          await setSetting("telegram_webhook_sync_error", webhookSyncError);
          console.error("webhook resync failed:", r.error);
        }
      } else {
        webhookSyncError = await getSetting<string>("telegram_webhook_sync_error", "");
      }
      webhook = await getWebhookInfo(botToken);
      // cache for the public health endpoint (no auth, no Telegram call)
      if (webhook) await setSetting("telegram_webhook_info", webhook);
    }
  }
  return Response.json({ account, bot, webhook, webhookSyncError });
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");

  try {
    if (action === "requestCode") {
      const apiId = Number(body.api_id);
      const apiHash = String(body.api_hash || "").trim();
      const phone = String(body.phone || "").trim();
      if (!apiId || !apiHash || !phone) throw new Error("api_id, api_hash and phone are required");
      await requestCode(apiId, apiHash, phone);
      return Response.json({ ok: true, step: "confirm" });
    }

    if (action === "confirm") {
      const code = String(body.code || "");
      if (!code) throw new Error("Enter the code you received in Telegram");
      const { phone } = await confirmCode(code);
      return Response.json({ ok: true, phone });
    }

    if (action === "disconnect") {
      await disconnectAccount();
      return Response.json({ ok: true });
    }

    if (action === "saveBot") {
      const token = String(body.token || "").trim();
      if (!/^\d+:[\w-]+$/.test(token)) throw new Error("That doesn't look like a bot token (format: 123456:ABC-DEF…)");
      const check = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
        signal: AbortSignal.timeout(10_000),
      });
      const data = await check.json();
      if (!data?.ok) throw new Error("Telegram rejected that token");

      // Point the webhook at this deployment so new posts arrive in realtime.
      const origin = new URL(req.url).origin;
      const hook = await registerWebhook(token, origin);
      if (!hook.ok) throw new Error(`Webhook setup failed: ${hook.error || "unknown error"}`);

      await setBotToken(token);
      return Response.json({ ok: true, username: data.result.username });
    }

    if (action === "removeBot") {
      const token = await getBotToken();
      if (token) {
        await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`, { signal: AbortSignal.timeout(10_000) }).catch(() => {});
      }
      await setBotToken("");
      return Response.json({ ok: true });
    }

    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e: any) {
    return Response.json({ error: String(e?.message || e).slice(0, 400) }, { status: 400 });
  }
}
