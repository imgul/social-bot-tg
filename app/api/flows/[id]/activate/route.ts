import { requireAuth } from "@/lib/auth";
import { publicFlow, setFlowActive } from "@/lib/flow/store";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const result = await setFlowActive(Number(id), body.active !== false);
  if (result.status !== 200) return Response.json({ error: result.error, issues: result.issues }, { status: result.status });
  return Response.json({ flow: publicFlow(result.row) });
}
