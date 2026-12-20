/** Pull new posts from followed channels.
 *  GET  — invoked by Vercel cron (daily) with `Authorization: Bearer CRON_SECRET`
 *         when CRON_SECRET is set; also usable manually with the same header.
 *  POST — authenticated "Check now" from the admin UI.
 */

import { requireAuth } from "@/lib/auth";
import { syncFollows } from "@/lib/tg";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function cronAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true; // no secret configured — allow (sync is idempotent + deduped)
  const got = req.headers.get("authorization") || "";
  return got === `Bearer ${secret}`;
}

async function run() {
  try {
    const result = await syncFollows();
    return Response.json({ ok: true, ...result });
  } catch (e: any) {
    return Response.json({ ok: false, error: String(e?.message || e).slice(0, 400) }, { status: 400 });
  }
}

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new Response("forbidden", { status: 403 });
  return run();
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  return run();
}
