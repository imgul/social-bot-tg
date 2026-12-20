/** Graph execution engine — SERVER ONLY.
 *
 * DAG walk with persisted per-node checkpoints (flow_node_executions),
 * branch activation from routing ports, skip cascading, per-invocation
 * time budget with a resumable `queued` state. Separate from the legacy
 * plan-driven pipeline runner; stage logic is reused via handlers.
 */

import { nowIso, parseJson, q, q1 } from "../db";
import { FLOW_NODE_MAP, resolveConfig } from "./defs";
import { HANDLERS } from "./handlers";
import { hasErrors, validateFlow, type FlowDefinition, type FlowEdge } from "./validate";

export type ExecStatus =
  | "pending"
  | "queued"
  | "running"
  | "waiting_for_approval"
  | "succeeded"
  | "failed"
  | "skipped"
  | "cancelled";

const TERMINAL: ExecStatus[] = ["succeeded", "failed", "skipped", "cancelled"];

function topoOrder(nodes: { id: string }[], edges: FlowEdge[]): string[] | null {
  const indeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) indeg.set(n.id, 0);
  for (const e of edges) {
    if (!indeg.has(e.source) || !indeg.has(e.target)) continue;
    adj.set(e.source, [...(adj.get(e.source) || []), e.target]);
    indeg.set(e.target, (indeg.get(e.target) || 0) + 1);
  }
  const queue = [...indeg.entries()].filter(([, d]) => d === 0).map(([id]) => id);
  const order: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const next of adj.get(id) || []) {
      const d = (indeg.get(next) || 0) - 1;
      indeg.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  return order.length === nodes.length ? order : null; // cycle → null
}

async function saveNodeRun(
  executionId: number,
  nodeId: string,
  row: {
    node_type?: string;
    status: string;
    input?: any;
    output?: any;
    error?: string | null;
    started_at?: string | null;
    finished_at?: string | null;
    duration_ms?: number | null;
  }
) {
  const payload = [
    row.status,
    row.input != null ? JSON.stringify(row.input) : null,
    row.output != null ? JSON.stringify(row.output) : null,
    row.error ?? null,
    row.started_at ?? null,
    row.finished_at ?? null,
    row.duration_ms ?? null,
    row.node_type ?? "",
    executionId,
    nodeId,
  ];
  const updated = await q(
    `UPDATE flow_node_executions SET status = ?, input = ?, output = ?, error = ?,
       started_at = ?, finished_at = ?, duration_ms = ?, node_type = ?
     WHERE execution_id = ? AND node_id = ?`,
    payload
  );
  // q() returns rows; for UPDATE without RETURNING it's [] on both dialects —
  // detect existence explicitly instead
  const exists = await q1(
    "SELECT id FROM flow_node_executions WHERE execution_id = ? AND node_id = ?",
    [executionId, nodeId]
  );
  if (!exists) {
    await q(
      `INSERT INTO flow_node_executions (execution_id, node_id, node_type, status, input, output, error, started_at, finished_at, duration_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        executionId,
        nodeId,
        row.node_type ?? "",
        row.status,
        row.input != null ? JSON.stringify(row.input) : null,
        row.output != null ? JSON.stringify(row.output) : null,
        row.error ?? null,
        row.started_at ?? null,
        row.finished_at ?? null,
        row.duration_ms ?? null,
      ]
    );
  }
  void updated;
}

/** Create an execution row (pending) for a flow. */
export async function createExecution(
  flowId: number,
  trigger: Record<string, any>,
  context: Record<string, any>,
  definitionSnapshot?: FlowDefinition
): Promise<number> {
  const flow = await q1("SELECT version, definition FROM flows WHERE id = ?", [flowId]);
  const now = nowIso();
  const ins = await q(
    `INSERT INTO flow_executions (flow_id, flow_version, status, trigger_data, context, definition_snapshot, started_at, updated_at)
     VALUES (?, ?, 'pending', ?, ?, ?, ?, ?) RETURNING id`,
    [
      flowId,
      Number(flow?.version || 1),
      JSON.stringify(trigger),
      JSON.stringify(context),
      JSON.stringify(definitionSnapshot || parseJson(flow?.definition, { nodes: [], edges: [] })),
      now,
      now,
    ]
  );
  const execId = Number(ins[0].id);
  return execId;
}

async function getFlowDefinition(flowId: number): Promise<FlowDefinition | null> {
  const flow = await q1("SELECT definition FROM flows WHERE id = ?", [flowId]);
  if (!flow) return null;
  return parseJson<FlowDefinition>(flow.definition, { nodes: [], edges: [] });
}

/**
 * Run (or resume) an execution. Stops cleanly at the node boundary when the
 * per-invocation budget is exhausted → status `queued` (call again to resume).
 */
export async function runFlowExecution(
  executionId: number,
  opts: { budgetMs?: number } = {}
): Promise<{ status: ExecStatus; error?: string }> {
  const budgetMs = opts.budgetMs ?? 40_000;
  const startedAt = Date.now();

  const exec = await q1("SELECT * FROM flow_executions WHERE id = ?", [executionId]);
  if (!exec) return { status: "failed", error: "execution not found" };
  const status = String(exec.status) as ExecStatus;
  if (TERMINAL.includes(status)) return { status };

  const flow = await q1("SELECT * FROM flows WHERE id = ?", [exec.flow_id]);
  if (!flow) return { status: "failed", error: "flow deleted" };

  const def = parseJson<FlowDefinition>(exec.definition_snapshot, { nodes: [], edges: [] });
  const issues = validateFlow(def);
  if (hasErrors(issues)) {
    const msg = issues.filter((i) => i.severity === "error").map((i) => i.message).join("; ");
    await finishExec(executionId, "failed", { error: msg });
    return { status: "failed", error: msg };
  }

  const order = topoOrder(def.nodes, def.edges);
  if (!order) {
    await finishExec(executionId, "failed", { error: "cycle in graph" });
    return { status: "failed", error: "cycle in graph" };
  }

  await q("UPDATE flow_executions SET status = 'running', updated_at = ? WHERE id = ?", [
    nowIso(), executionId,
  ]);

  const runs = await q("SELECT * FROM flow_node_executions WHERE execution_id = ?", [executionId]);
  const runByNode = new Map(runs.map((r) => [String(r.node_id), r]));
  const nodeById = new Map(def.nodes.map((n) => [n.id, n]));
  const context = parseJson<any>(exec.context, {});
  const trigger = parseJson<any>(exec.trigger_data, {});

  type Outcome = { status: ExecStatus; output: Record<string, any>; routing?: string | null };
  const outcome = new Map<string, Outcome>();

  // seed outcomes from persisted runs (resume) + trigger seed
  for (const r of runs) {
    const st = String(r.status) as ExecStatus;
    if (st === "succeeded" || st === "skipped") {
      outcome.set(String(r.node_id), {
        status: st,
        output: parseJson<any>(r.output, {}),
        routing: st === "succeeded" ? parseJson<any>(r.output, {}).__routing ?? null : null,
      });
    }
  }

  const edgeActive = (e: FlowEdge): boolean => {
    const src = outcome.get(e.source);
    if (!src || src.status !== "succeeded") return false;
    if (src.routing == null) return true;
    const srcDef = FLOW_NODE_MAP[nodeById.get(e.source)?.type || ""];
    const handle = e.sourceHandle || srcDef?.outputs[0]?.id || "";
    return handle === src.routing;
  };

  for (const nodeId of order) {
    const node = nodeById.get(nodeId);
    if (!node) continue;
    const defn = FLOW_NODE_MAP[node.type];
    if (!defn) continue;

    const prior = outcome.get(nodeId);
    if (prior && (prior.status === "succeeded" || prior.status === "skipped")) continue;

    const incoming = def.edges.filter((e) => e.target === nodeId);

    if (defn.isTrigger) {
      if (!prior) {
        const t0 = Date.now();
        const started = nowIso();
        const handler = HANDLERS[node.type];
        let result: any;
        try {
          result = handler
            ? await handler({ config: resolveConfig(node.type, node.config), input: { trigger }, context, flow, flow_settings: def.settings, node: { id: node.id, type: node.type } })
            : { error: `no trigger handler for ${node.type}` };
        } catch (e: any) {
          result = { error: String(e?.message || e) };
        }
        const st: ExecStatus = result?.error ? "failed" : "succeeded";
        const out = result?.output || {};
        await saveNodeRun(executionId, nodeId, {
          node_type: node.type,
          status: st,
          input: { trigger },
          output: out,
          error: result?.error || null,
          started_at: started,
          finished_at: nowIso(),
          duration_ms: Date.now() - t0,
        });
        outcome.set(nodeId, { status: st, output: out });
        if (st === "failed") {
          await finishExec(executionId, "failed", { error: result.error });
          return { status: "failed", error: result.error };
        }
      }
      continue;
    }

    // decide: run / skip
    const activeIncoming = incoming.filter(edgeActive);
    if (incoming.length === 0 || activeIncoming.length === 0) {
      outcome.set(nodeId, { status: "skipped", output: {} });
      await saveNodeRun(executionId, nodeId, {
        node_type: node.type,
        status: "skipped",
        input: {},
        output: {},
        started_at: nowIso(),
        finished_at: nowIso(),
        duration_ms: 0,
      });
      continue;
    }

    // gather inputs from active edges (last wins per port)
    const inputs: Record<string, any> = {};
    for (const e of activeIncoming) {
      const srcNode = nodeById.get(e.source)!;
      const srcDef = FLOW_NODE_MAP[srcNode.type]!;
      const srcOut = outcome.get(e.source)?.output || {};
      const port = e.sourceHandle || srcDef.outputs[0]?.id || "out";
      const targetPort = e.targetHandle || defn.inputs[0]?.id || "in";
      inputs[targetPort] = srcOut[port] ?? srcOut;
    }

    // budget check at the node boundary (resumable)
    if (Date.now() - startedAt > budgetMs) {
      await q("UPDATE flow_executions SET status = 'queued', updated_at = ? WHERE id = ?", [
        nowIso(), executionId,
      ]);
      return { status: "queued" };
    }

    const handler = HANDLERS[node.type];
    if (!handler) {
      await finishExec(executionId, "failed", { error: `no handler for "${node.type}"` });
      return { status: "failed", error: `no handler for "${node.type}"` };
    }

    const t0 = Date.now();
    const startedIso = nowIso();
    await saveNodeRun(executionId, nodeId, {
      node_type: node.type,
      status: "running",
      input: inputs,
      started_at: startedIso,
    });

    let result;
    try {
      result = await handler({
        config: resolveConfig(node.type, node.config),
        input: inputs,
        context,
        flow,
        flow_settings: def.settings,
        node: { id: node.id, type: node.type },
      });
    } catch (e: any) {
      result = { error: String(e?.message || e) };
    }

    const duration = Date.now() - t0;
    const nodeStatus: ExecStatus =
      result.status === "skipped" ? "skipped" : result.error ? "failed" : "succeeded";

    // persist routing decision inside the output so resumes keep branch state
    const output = { ...(result.output || {}), ...(result.routing ? { __routing: result.routing } : {}) };
    await saveNodeRun(executionId, nodeId, {
      node_type: node.type,
      status: nodeStatus,
      input: inputs,
      output,
      error: result.error || null,
      started_at: startedIso,
      finished_at: nowIso(),
      duration_ms: duration,
    });
    outcome.set(nodeId, { status: nodeStatus, output, routing: result.routing ?? null });

    if (nodeStatus === "failed") {
      // cascade: remaining nodes become skipped, execution fails
      for (const rest of order) {
        if (outcome.has(rest)) continue;
        outcome.set(rest, { status: "skipped", output: {} });
        await saveNodeRun(executionId, rest, {
          node_type: nodeById.get(rest)?.type || "",
          status: "skipped",
          input: {},
          output: {},
          started_at: nowIso(),
          finished_at: nowIso(),
          duration_ms: 0,
        });
      }
      await finishExec(executionId, "failed", { error: result.error || "node failed" });
      return { status: "failed", error: result.error || "node failed" };
    }
  }

  // succeeded — capture final_output as the execution result if present
  const finalNode = def.nodes.find((n) => n.type === "final_output");
  const resultPayload = finalNode
    ? outcome.get(finalNode.id)?.output || null
    : null;
  await finishExec(executionId, "succeeded", { result: resultPayload });
  return { status: "succeeded" };
}

async function finishExec(
  executionId: number,
  status: ExecStatus,
  extra: { error?: string | null; result?: any } = {}
) {
  const now = nowIso();
  await q(
    `UPDATE flow_executions SET status = ?, error = ?, result = COALESCE(?, result),
       finished_at = ?, updated_at = ? WHERE id = ?`,
    [
      status,
      extra.error ?? null,
      extra.result != null ? JSON.stringify(extra.result) : null,
      now,
      now,
      executionId,
    ]
  );
}

/** Find active flows whose trigger scope covers this post; run each inline.
 *  Returns true when at least one flow matched (legacy pipeline then skips). */
export async function completeFlowPost(executionId: number, status: ExecStatus, error?: string) {
  const exec = await q1("SELECT context FROM flow_executions WHERE id = ?", [executionId]);
  const context = parseJson<any>(exec?.context, {});
  const postId = Number(context?.post_id || 0);
  if (!postId) return;
  if (status === "succeeded") {
    // A filtered post must remain filtered; otherwise put it in the existing
    // Inbox-ready state, unless a human has already approved/published it.
    await q("UPDATE posts SET status = 'ready', error = NULL, updated_at = ? WHERE id = ? AND status IN ('new', 'processing')", [nowIso(), postId]);
  } else if (status === "failed") {
    await q("UPDATE posts SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status NOT IN ('approved', 'published', 'filtered')", [error || "Workflow execution failed.", nowIso(), postId]);
  } else if (status === "queued" || status === "running") {
    // Exclude from legacy `new` post sweeps while keeping a durable checkpoint.
    await q("UPDATE posts SET status = 'processing', error = NULL, updated_at = ? WHERE id = ? AND status = 'new'", [nowIso(), postId]);
  }
}

export async function processPostViaFlows(postId: number): Promise<boolean> {
  const post = await q1("SELECT id, channel_id FROM posts WHERE id = ?", [postId]);
  if (!post) return false;
  const flows = await q("SELECT * FROM flows WHERE enabled = 1 AND status = 'active' AND active_definition IS NOT NULL ORDER BY active_priority DESC, activated_at DESC, id DESC");
  for (const flow of flows) {
    const def = parseJson<FlowDefinition>(flow.active_definition, { nodes: [], edges: [] });
    const trigger = def.nodes.find((n) => FLOW_NODE_MAP[n.type]?.isTrigger);
    if (!trigger || !trigger.type.startsWith("telegram_")) continue;
    const chans = Array.isArray(trigger.config?.channels) ? trigger.config.channels.map(Number) : [];
    if (chans.length > 0 && !chans.includes(Number(post.channel_id))) continue;
    try {
      // First active matching graph wins. Never fan out one Telegram post to
      // several graph workflows; legacy routing remains untouched if none match.
      const execId = await createExecution(
        Number(flow.id),
        { type: trigger.type },
        { post_id: postId },
        def
      );
      const result = await runFlowExecution(execId);
      await completeFlowPost(execId, result.status, result.error);
    } catch (e: any) {
      console.error(`flow ${flow.id} execution failed for post ${postId}`, e);
      await q("UPDATE posts SET status = 'failed', error = ?, updated_at = ? WHERE id = ? AND status NOT IN ('approved', 'published', 'filtered')", [String(e?.message || e), nowIso(), postId]);
    }
    return true;
  }
  return false;
}
