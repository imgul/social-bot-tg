import { getSetting, q } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  // `q` runs ensureSchema (DDL + seed) first, so `db: ok` also proves the
  // schema is applied and seeded. Errors are collapsed to a status only —
  // this endpoint is public and must not leak SQL details.
  let db = "ok";
  try {
    await q("SELECT 1 AS ok");
  } catch {
    db = "error";
  }
  // cached by the telegram status endpoint (no secrets) — lets anyone see
  // whether the webhook is registered and what Telegram last reported
  let telegram: { webhook: unknown; sync_error: string } | null = null;
  try {
    const webhook = await getSetting<any>("telegram_webhook_info", null);
    const sync_error = await getSetting<string>("telegram_webhook_sync_error", "");
    if (webhook || sync_error) telegram = { webhook, sync_error };
  } catch {
    telegram = null;
  }
  return Response.json({
    ok: true,
    admin_password_default: !process.env.ADMIN_PASSWORD,
    db,
    telegram,
  });
}
