import { requireAuth } from "@/lib/auth";
import { nowIso, parseJson, q, q1 } from "@/lib/db";
import { publish } from "@/lib/publish";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Ctx = { params: Promise<{ id: string }> };

function contentFor(generated: Record<string, any>, platform: string): string | null {
  if (!generated) return null;
  if (platform === "blog") {
    const blog = generated.blog;
    if (blog && typeof blog === "object" && blog.content_md) {
      return `# ${blog.title || ""}\n\n${blog.summary || ""}\n\n${blog.content_md}`;
    }
    if (typeof blog === "string") return blog;
    return null;
  }
  if (platform === "x") {
    const x = generated.x;
    if (Array.isArray(x) && x.length) return x.join("\n\n");
    if (typeof x === "string" && x) return x;
    return null;
  }
  const val = generated[platform];
  return typeof val === "string" && val.trim() ? val : null;
}

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const p = await q1("SELECT * FROM posts WHERE id = ?", [Number(id)]);
  if (!p) return Response.json({ detail: "not found" }, { status: 404 });
  if (p.status === "filtered") return Response.json({ detail: "cannot publish a filtered post" }, { status: 400 });

  const generated = parseJson<Record<string, any> | null>(p.generated, null);
  if (!generated) return Response.json({ detail: "post has no generated content — run the pipeline first" }, { status: 400 });

  const accounts = await q("SELECT * FROM social_accounts WHERE enabled = 1 ORDER BY id");
  if (!accounts.length) return Response.json({ detail: "no enabled social accounts configured" }, { status: 400 });

  const results: any[] = [];
  for (const acc of accounts) {
    const cfg = parseJson<Record<string, any>>(acc.config, {});
    const content = contentFor(generated, acc.platform);
    if (content == null) {
      await q(
        `INSERT INTO deliveries (post_id, social_account_id, platform, status, payload, created_at)
         VALUES (?, ?, ?, 'skipped', ?, ?)`,
        [p.id, acc.id, acc.platform, JSON.stringify({ reason: "no content for platform" }), nowIso()]
      );
      results.push({ platform: acc.platform, status: "skipped" });
      continue;
    }
    const res = await publish(acc.platform, content, cfg);
    await q(
      `INSERT INTO deliveries (post_id, social_account_id, platform, status, payload, external_id, error, created_at, sent_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        p.id, acc.id, acc.platform,
        res.ok ? "sent" : "failed",
        JSON.stringify({ text: content.slice(0, 2000), dry_run: !!res.dry_run }),
        res.external_id ?? null,
        res.error ?? null,
        nowIso(),
        res.ok ? nowIso() : null,
      ]
    );
    results.push({ platform: acc.platform, status: res.ok ? "sent" : "failed", error: res.error, dry_run: !!res.dry_run });
  }

  const sent = results.filter((r) => r.status === "sent").length;
  if (sent) await q("UPDATE posts SET status = 'published', updated_at = ? WHERE id = ?", [nowIso(), p.id]);
  return Response.json({ ok: true, results });
}
