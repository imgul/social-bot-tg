/** Run the pipeline over posts stuck in 'new' (e.g. imported history), with a
 *  time budget so it fits a serverless invocation. Returns remaining count. */

import { requireAuth } from "@/lib/auth";
import { q } from "@/lib/db";
import { processPost } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const limit = Math.min(Math.max(Number(body.limit) || 15, 1), 50);
  const budgetMs = Math.min(Math.max(Number(body.budget_ms) || 30_000, 5_000), 50_000);

  const rows = await q("SELECT id FROM posts WHERE status = 'new' ORDER BY created_at ASC LIMIT ?", [limit]);
  const deadline = Date.now() + budgetMs;
  let processed = 0;
  for (const r of rows) {
    if (Date.now() > deadline) break;
    try {
      await processPost(r.id);
      processed++;
    } catch {
      /* processPost marks failures itself */
    }
  }
  const remaining = Number((await q("SELECT COUNT(*) AS c FROM posts WHERE status = 'new'"))[0]?.c ?? 0);
  return Response.json({ processed, remaining });
}
