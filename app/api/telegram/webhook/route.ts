/** Telegram webhook endpoint — set with:
 *  curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
 *    -d "url=https://<your-domain>/api/telegram/webhook" \
 *    -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
 */

import { extractPost, ingestNormalizedPost, processPost, sendTelegramMessage } from "@/lib/telegram";
import { getBotToken } from "@/lib/tg";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  // optional secret check
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret) {
    const got = req.headers.get("x-telegram-bot-api-secret-token");
    if (got !== secret) return new Response("forbidden", { status: 403 });
  }
  const botToken = await getBotToken();
  if (!botToken) return new Response("ok", { status: 200 }); // not configured

  const update = await req.json().catch(() => null);
  const parsed = update ? extractPost(update) : null;
  if (parsed) {
    try {
      const postId = await ingestNormalizedPost(parsed);
      // confirm receipt to whoever forwarded it (DM chat), best-effort
      const dmChat = update?.message?.chat?.id;
      if (dmChat) {
        try {
          await sendTelegramMessage(
            String(dmChat),
            `✅ Received “${parsed.chat_title}” — queued for processing.`,
            botToken
          );
        } catch { /* reply is a nicety, never block the pipeline */ }
      }
      await processPost(postId);
    } catch (e) {
      console.error("telegram webhook pipeline error", e);
      // still 200 so Telegram doesn't retry endlessly
    }
  } else if (update?.message?.text?.startsWith("/start")) {
    try {
      await sendTelegramMessage(
        String(update.message.chat.id),
        "Forward any channel post to me and I’ll run it through the pipeline. " +
          "For instant delivery, add me as an admin of your own channels.",
        botToken
      );
    } catch { /* ignore */ }
  }
  return new Response("ok", { status: 200 });
}
