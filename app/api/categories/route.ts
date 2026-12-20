import { requireAuth } from "@/lib/auth";
import { q, q1 } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const rows = await q("SELECT * FROM categories ORDER BY id");
  return Response.json(
    rows.map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      color: c.color,
      enabled: Number(c.enabled) === 1,
    }))
  );
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  if (!body.name) return Response.json({ detail: "name required" }, { status: 400 });
  const dup = await q1("SELECT id FROM categories WHERE name = ?", [String(body.name)]);
  if (dup) return Response.json({ detail: "category exists" }, { status: 409 });
  const ins = await q("INSERT INTO categories (name, description, color, enabled) VALUES (?, ?, ?, ?) RETURNING id", [
    String(body.name),
    body.description || null,
    body.color || "#5b8def",
    body.enabled === false ? 0 : 1,
  ]);
  return Response.json({ id: ins[0].id });
}
