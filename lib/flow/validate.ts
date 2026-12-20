/** Graph validation for Workflow Studio — pure, no I/O, unit-tested. */

import { FLOW_NODE_MAP, resolveConfig, type FlowNodeDefinition } from "./defs";

export type FlowNode = {
  id: string;
  type: string;
  position?: { x: number; y: number };
  config?: Record<string, any>;
};

export type FlowEdge = {
  id?: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
};

export type FlowDefinition = {
  nodes: FlowNode[];
  edges: FlowEdge[];
  viewport?: { x: number; y: number; zoom?: number };
  settings?: { llm?: import("../llm-providers").LlmSelection; [key: string]: any };
};

export type ValidationIssue = {
  severity: "error" | "warning";
  message: string;
  nodeId?: string;
};

export function validateFlow(def: FlowDefinition): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const nodes = Array.isArray(def?.nodes) ? def.nodes : [];
  const edges = Array.isArray(def?.edges) ? def.edges : [];

  if (nodes.length === 0) {
    issues.push({ severity: "error", message: "The workflow is empty — add a trigger and some actions." });
    return issues;
  }

  const byId = new Map<string, FlowNode>();
  for (const n of nodes) {
    if (!n?.id || !n?.type) {
      issues.push({ severity: "error", message: "Every node needs an id and a type." });
      continue;
    }
    if (byId.has(n.id)) {
      issues.push({ severity: "error", message: `Duplicate node id "${n.id}".`, nodeId: n.id });
    }
    byId.set(n.id, n);
    if (!FLOW_NODE_MAP[n.type]) {
      issues.push({ severity: "error", message: `Unknown node type "${n.type}".`, nodeId: n.id });
    }
  }

  // exactly one trigger
  const triggers = nodes.filter((n) => FLOW_NODE_MAP[n.type]?.isTrigger);
  if (triggers.length === 0) {
    issues.push({ severity: "error", message: "Missing trigger — every workflow needs exactly one trigger node." });
  } else if (triggers.length > 1) {
    issues.push({
      severity: "error",
      message: `Found ${triggers.length} triggers — keep exactly one.`,
      nodeId: triggers[1].id,
    });
  }

  // edges: endpoints, ports, types
  const adj = new Map<string, string[]>();
  for (const e of edges) {
    const src = byId.get(e.source);
    const tgt = byId.get(e.target);
    if (!src || !tgt) {
      issues.push({
        severity: "error",
        message: `Connection references a missing node (${!src ? e.source : e.target}).`,
      });
      continue;
    }
    const srcDef: FlowNodeDefinition | undefined = FLOW_NODE_MAP[src.type];
    const tgtDef: FlowNodeDefinition | undefined = FLOW_NODE_MAP[tgt.type];
    if (!srcDef || !tgtDef) continue; // unknown types already reported

    const outPort = srcDef.outputs.find((p) => p.id === (e.sourceHandle || srcDef.outputs[0]?.id));
    const inPort = tgtDef.inputs.find((p) => p.id === (e.targetHandle || tgtDef.inputs[0]?.id));
    if (srcDef.outputs.length > 0 && !outPort) {
      issues.push({
        severity: "error",
        message: `"${srcDef.label}" has no output port "${e.sourceHandle}".`,
        nodeId: src.id,
      });
    }
    if (tgtDef.inputs.length > 0 && !inPort) {
      issues.push({
        severity: "error",
        message: `"${tgtDef.label}" has no input port "${e.targetHandle}".`,
        nodeId: tgt.id,
      });
    }
    if (outPort && inPort) {
      const sType = outPort.data || "any";
      const tType = inPort.data || "any";
      if (sType !== "any" && tType !== "any" && sType !== tType) {
        issues.push({
          severity: "error",
          message: `Incompatible ports: ${sType} → ${tType} (${srcDef.label} → ${tgtDef.label}).`,
          nodeId: tgt.id,
        });
      }
    }
    if (!adj.has(e.source)) adj.set(e.source, []);
    adj.get(e.source)!.push(e.target);
  }

  // cycle detection (DFS)
  const state = new Map<string, 0 | 1 | 2>();
  let cycle = false;
  const visit = (id: string) => {
    if (cycle) return;
    state.set(id, 1);
    for (const next of adj.get(id) || []) {
      const st = state.get(next) || 0;
      if (st === 1) {
        cycle = true;
        return;
      }
      if (st === 0) visit(next);
    }
    state.set(id, 2);
  };
  for (const id of byId.keys()) if ((state.get(id) || 0) === 0) visit(id);
  if (cycle) {
    issues.push({ severity: "error", message: "The workflow contains a cycle — graphs must be acyclic." });
  }

  // reachability from the trigger (warnings)
  const trigger = triggers[0];
  if (trigger && !cycle) {
    const seen = new Set<string>([trigger.id]);
    const queue = [trigger.id];
    while (queue.length) {
      const id = queue.shift()!;
      for (const next of adj.get(id) || []) if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
    for (const n of nodes) {
      if (!seen.has(n.id) && n.id !== trigger.id) {
        issues.push({
          severity: "warning",
          message: `"${FLOW_NODE_MAP[n.type]?.label || n.type}" is not connected to the trigger.`,
          nodeId: n.id,
        });
      }
      if (n.id !== trigger.id && (FLOW_NODE_MAP[n.type]?.inputs.length || 0) > 0 && !incoming(n.id)) {
        issues.push({
          severity: "warning",
          message: `"${FLOW_NODE_MAP[n.type]?.label || n.type}" has no incoming connection.`,
          nodeId: n.id,
        });
      }
    }
    function incoming(id: string) {
      return edges.some((e) => e.target === id);
    }
  }

  // required config fields
  for (const n of nodes) {
    const def = FLOW_NODE_MAP[n.type];
    if (!def) continue;
    const cfg = resolveConfig(n.type, n.config);
    for (const f of def.fields) {
      if (f.required) {
        const v = cfg[f.key];
        if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) {
          issues.push({
            severity: "error",
            message: `"${def.label}": ${f.label} is required.`,
            nodeId: n.id,
          });
        }
      }
    }
  }

  return issues;
}

export function hasErrors(issues: ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === "error");
}
