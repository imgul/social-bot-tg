import { requireAuth } from "@/lib/auth";
import { parseJson, q1 } from "@/lib/db";
import { createExecution, runFlowExecution } from "@/lib/flow/execute";
import { parseFlowDefinition } from "@/lib/flow/store";
import { validateFlow } from "@/lib/flow/validate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: Request, { params }: Ctx) {
  const denied = requireAuth(req);
  if (denied) return denied;
  const { id } = await params;
  const flow = await q1("SELECT * FROM flows WHERE id = ?", [Number(id)]);
  if (!flow) return Response.json({ error: "Workflow not found." }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const def = parseFlowDefinition(body.definition ?? parseJson(flow.definition, null));
  if (!def) return Response.json({ error: "Workflow graph is invalid or too large." }, { status: 400 });
  const issues = validateFlow(def);
  if (issues.some((i) => i.severity === "error")) {
    return Response.json({ error: "Fix validation errors before testing.", issues }, { status: 400 });
  }
  const postId = Number(body.post_id || 0);
  let input: Record<string, any> = body.input && typeof body.input === "object" ? body.input : {};
  if (Buffer.byteLength(JSON.stringify(input), "utf8") > 64_000) {
    return Response.json({ error: "Test input exceeds 64 KB." }, { status: 413 });
  }
  if (postId) {
    const post = await q1("SELECT id, channel_id, telegram_message_id FROM posts WHERE id = ?", [postId]);
    if (!post) return Response.json({ error: "Post not found." }, { status: 404 });
    input = { ...input, post_id: postId };
  }
  const triggerNode = def.nodes.find((n) => n.type === "telegram_channel_trigger");
  if (triggerNode && !postId) {
    return Response.json({ error: "Telegram trigger tests require a post_id." }, { status: 400 });
  }
  const executionId = await createExecution(
    Number(id),
    { type: triggerNode?.type || "manual_trigger", test: true },
    { ...(postId ? { post_id: postId } : {}), input },
    def
  );
  const result = await runFlowExecution(executionId, { budgetMs: 45_000 });
  return Response.json({ execution_id: executionId, ...result, issues }, { status: result.status === "failed" ? 422 : 200 });
}
