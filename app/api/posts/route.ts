import { requireAuth } from "@/lib/auth";
import { parseJson, q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const status = url.searchParams.get("status");
  const category = url.searchParams.get("category");
  const search = url.searchParams.get("q");
  const limit = Math.min(Number(url.searchParams.get("limit") || 50), 200);
  const offset = Math.max(Number(url.searchParams.get("offset") || 0), 0);

  const where: string[] = [];
  const params: any[] = [];
  if (status && status !== "all") {
    where.push("p.status = ?");
    params.push(status);
  }
  if (category) {
    where.push("p.category = ?");
    params.push(category);
  }
  if (search) {
    where.push("(p.raw_text LIKE ? OR p.title LIKE ?)");
    params.push(`%${search}%`, `%${search}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const totalRow = await q1(`SELECT COUNT(*) AS c FROM posts p ${whereSql}`, params);
  const rows = await q(
    `SELECT p.id, p.title, p.raw_text, p.status, p.category, p.tags, p.created_at,
            c.title AS channel_title
     FROM posts p LEFT JOIN channels c ON c.id = p.channel_id
     ${whereSql}
     ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return Response.json({
    total: Number(totalRow?.c ?? 0),
    items: rows.map((p) => ({
      id: p.id,
      title: (p.title || (p.raw_text || "").slice(0, 80)).trim(),
      channel: p.channel_title || "?",
      category: p.category,
      status: p.status,
      tags: parseJson<string[]>(p.tags, []),
      created_at: p.created_at,
    })),
  });
}
