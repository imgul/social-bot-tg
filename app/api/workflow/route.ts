import { requireAuth } from "@/lib/auth";
import { getSetting, parseJson, q, q1, setSetting } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;

  const wf = await q1("SELECT * FROM workflows WHERE key = 'default'");
  if (!wf) return Response.json({ detail: "workflow not seeded" }, { status: 404 });
  const stages = await q("SELECT * FROM stages WHERE workflow_id = ? ORDER BY position", [wf.id]);
  const settings = await getSetting("workflow_settings", {});

  return Response.json({
    id: wf.id,
    name: wf.name,
    description: wf.description,
    enabled: Number(wf.enabled) === 1,
    settings,
    stages: stages.map((s) => ({
      id: s.id,
      key: s.key,
      name: s.name,
      enabled: Number(s.enabled) === 1,
      position: s.position,
      prompt: s.prompt,
      config: parseJson(s.config, {}),
    })),
  });
}

export async function PUT(req: Request) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));

  for (const s of body.stages || []) {
    const existing = await q1("SELECT id FROM stages WHERE id = ?", [s.id]);
    if (!existing) continue;
    if (s.enabled !== undefined) await q("UPDATE stages SET enabled = ? WHERE id = ?", [s.enabled ? 1 : 0, s.id]);
    if (s.prompt !== undefined) await q("UPDATE stages SET prompt = ? WHERE id = ?", [s.prompt, s.id]);
    if (s.config !== undefined) await q("UPDATE stages SET config = ? WHERE id = ?", [JSON.stringify(s.config), s.id]);
    if (s.position !== undefined) await q("UPDATE stages SET position = ? WHERE id = ?", [s.position, s.id]);
  }
  if (body.settings) await setSetting("workflow_settings", body.settings);
  return Response.json({ ok: true });
}
