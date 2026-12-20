import { requireAuth } from "@/lib/auth";
import { parseJson, q } from "@/lib/db";

export const dynamic = "force-dynamic";

function mask(cfg: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(cfg || {})) {
    if (typeof v === "string" && /token|secret|key|password/i.test(k)) {
      out[k] = v.length > 4 ? v.slice(0, 4) + "…" : "****";
    } else {
      out[k] = v;
    }
  }
  return out;
}

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const rows = await q("SELECT * FROM social_accounts ORDER BY id");
  return Response.json(
    rows.map((a) => {
      const cfg = parseJson<Record<string, any>>(a.config, {});
      return {
        id: a.id,
        platform: a.platform,
        name: a.name,
        enabled: Number(a.enabled) === 1,
        has_credentials: Object.keys(cfg).length > 0,
        config: mask(cfg),
      };
    })
  );
}

export async function POST(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  if (!body.platform) return Response.json({ detail: "platform required" }, { status: 400 });
  const ins = await q(
    "INSERT INTO social_accounts (platform, name, enabled, config) VALUES (?, ?, ?, ?) RETURNING id",
    [String(body.platform), body.name || "", body.enabled === false ? 0 : 1, JSON.stringify(body.config || {})]
  );
  return Response.json({ id: ins[0].id });
}
