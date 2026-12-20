/** Telegram webhook endpoint — set with:
 *  curl "https://api.telegram.org/bot<TOKEN>/setWebhook" \
 *    -d "url=https://<your-domain>/api/telegram/webhook" \
 *    -d "secret_token=<TELEGRAM_WEBHOOK_SECRET>"
 */

import { config } from "@/lib/config";
import { extractPost, ingestNormalizedPost, processPost } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  // optional secret check
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret) {
    const got = req.headers.get("x-telegram-bot-api-secret-token");
    if (got !== secret) return new Response("forbidden", { status: 403 });
  }
  if (!config.telegramBotToken) return new Response("ok", { status: 200 }); // not configured

  const update = await req.json().catch(() => null);
  const parsed = update ? extractPost(update) : null;
  if (parsed) {
    try {
      const postId = await ingestNormalizedPost(parsed);
      await processPost(postId);
    } catch (e) {
      console.error("telegram webhook pipeline error", e);
      // still 200 so Telegram doesn't retry endlessly
    }
  }
  return new Response("ok", { status: 200 });
}
