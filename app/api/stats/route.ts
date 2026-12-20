import { requireAuth } from "@/lib/auth";
import { q, q1 } from "@/lib/db";
import { llmStatus } from "@/lib/llm";
import { getBotToken, isAccountConnected } from "@/lib/tg";

export const dynamic = "force-dynamic";

async function count(status?: string): Promise<number> {
  const row = status
    ? await q1("SELECT COUNT(*) AS c FROM posts WHERE status = ?", [status])
    : await q1("SELECT COUNT(*) AS c FROM posts");
  return Number(row?.c ?? 0);
}

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;

  const [total, ready, approved, published, filtered, failed, channels, accounts, deliveries, topCats, recent] =
    await Promise.all([
      count(),
      count("ready"),
      count("approved"),
      count("published"),
      count("filtered"),
      count("failed"),
      q1("SELECT COUNT(*) AS c FROM channels").then((r) => Number(r?.c ?? 0)),
      q1("SELECT COUNT(*) AS c FROM social_accounts").then((r) => Number(r?.c ?? 0)),
      q("SELECT status, COUNT(*) AS c FROM deliveries GROUP BY status"),
      q(
        `SELECT category AS name, COUNT(*) AS c FROM posts
         WHERE category IS NOT NULL AND category != '' AND status != 'filtered'
         GROUP BY category ORDER BY c DESC LIMIT 6`
      ),
      q(
        `SELECT p.id, p.title, p.raw_text, p.status, p.category, p.created_at, c.title AS channel_title
         FROM posts p LEFT JOIN channels c ON c.id = p.channel_id
         ORDER BY p.created_at DESC LIMIT 8`
      ),
    ]);

  const deliveryMap: Record<string, number> = {};
  for (const d of deliveries) deliveryMap[d.status] = Number(d.c);

  return Response.json({
    total_posts: total,
    ready,
    approved,
    published,
    filtered,
    failed,
    channels,
    social_accounts: accounts,
    deliveries: deliveryMap,
    top_categories: topCats.map((r) => ({ name: r.name, count: Number(r.c) })),
    recent: recent.map((p) => ({
      id: p.id,
      title: (p.title || (p.raw_text || "").slice(0, 80)).trim(),
      channel: p.channel_title || "?",
      category: p.category,
      status: p.status,
      created_at: p.created_at,
    })),
    llm: await llmStatus(), // { available, model, source }
    telegram_connected: !!(await getBotToken()) || (await isAccountConnected()),
  });
}
