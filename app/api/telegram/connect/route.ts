/** Telegram connection management: account login flow + bot token. */

import { requireAuth } from "@/lib/auth";
import { accountStatus, confirmCode, disconnectAccount, getBotToken, requestCode, setBotToken } from "@/lib/tg";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const [account, botToken] = await Promise.all([accountStatus(), getBotToken()]);
  let bot: { connected: boolean; username?: string } = { connected: !!botToken };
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
  }
  return Response.json({ account, bot });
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
      const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
      const hookRes = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: `${origin}/api/telegram/webhook`,
          ...(secret ? { secret_token: secret } : {}),
          allowed_updates: ["channel_post", "edited_channel_post"],
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const hook = await hookRes.json();
      if (!hook?.ok) throw new Error(`Webhook setup failed: ${hook?.description || "unknown error"}`);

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
