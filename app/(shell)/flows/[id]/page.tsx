"use client";

import "@xyflow/react/dist/style.css";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Connection,
  type Edge,
  type Node,
  type NodeChange,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import {
  Activity, AlignLeft, ArrowLeft, ArrowRight, Braces, Check, ChevronDown, CircleAlert, CircleCheck,
  Clock3, Copy, FileCheck2, GitBranch, GripVertical, Inbox, Languages, ListChecks, Loader2, Merge, MessageSquare,
  MoreHorizontal, PenLine, Play, Plus, Redo2, Save, Search, Send, Settings2, ShieldCheck, Sparkles, Table2, TableProperties, Tags,
  Trash2, Undo2, Workflow, X, Zap, ZoomIn,
} from "lucide-react";
import { toast } from "sonner";
import { api, UnauthorizedError } from "@/lib/client";
import { FLOW_CATEGORIES, FLOW_NODES, FLOW_NODE_MAP, resolveConfig, type FieldDef, type FlowNodeDefinition } from "@/lib/flow/defs";
import { LLM_PROVIDERS, type LlmSelection } from "@/lib/llm-providers";
import { hasErrors, validateFlow, type FlowDefinition } from "@/lib/flow/validate";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

const ICONS: Record<string, any> = {
  Play, MessageSquare, ShieldCheck, Tags, Languages, PenLine: Sparkles,
  Sparkles, Inbox, FileCheck2, GitBranch, Braces, Table2, TableProperties, AlignLeft, Send, ListChecks, Merge,
};

type CanvasNodeData = { type: string; config: Record<string, any>; executionStatus?: string; label?: string };
type CanvasNode = Node<CanvasNodeData, "studio">;
type FlowRow = {
  id: number; name: string; status: string; enabled: boolean; version: number; priority: number; active_priority: number;
  definition: FlowDefinition; active_definition?: FlowDefinition | null; executions?: ExecSummary[];
};
type PostOption = { id: number; title: string; channel: string; status: string };
type ExecSummary = { id: number; status: string; started_at: string; error?: string };
type ExecDetail = { execution: any; nodes: any[] };

type Snapshot = { nodes: CanvasNode[]; edges: Edge[] };

function StudioNode({ data, selected }: NodeProps<CanvasNode>) {
  const def = FLOW_NODE_MAP[data.type];
  const Icon = ICONS[def?.icon] || Workflow;
  const color = def?.category === "trigger" ? "text-sky-600 bg-sky-500/10" :
    def?.category === "content" ? "text-violet-600 bg-violet-500/10" :
    def?.category === "review" ? "text-amber-600 bg-amber-500/10" : "text-primary bg-primary/10";
  const outputs = def?.outputs || [];
  return (
    <div className={cn("relative min-w-[190px] max-w-[230px] rounded-xl border bg-card shadow-sm transition-shadow", selected && "border-primary ring-2 ring-primary/15", data.executionStatus === "failed" && "border-destructive", data.executionStatus === "succeeded" && "border-emerald-500")}>
      {(def?.inputs || []).map((port, i) => (
        <Handle key={port.id} type="target" id={port.id} position={Position.Left} style={{ top: `${(i + 1) * 100 / ((def?.inputs.length || 0) + 1)}%` }} className="!size-2.5 !border-2 !border-background !bg-muted-foreground" />
      ))}
      <div className="flex items-start gap-3 p-3">
        <span className={cn("grid size-9 shrink-0 place-items-center rounded-lg", color)}><Icon className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{data.label || def?.label || data.type}</p>
          <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-muted-foreground">{def?.description}</p>
          {data.executionStatus && <span className={cn("mt-2 inline-flex items-center gap-1 text-[10px] font-medium", data.executionStatus === "failed" ? "text-destructive" : data.executionStatus === "succeeded" ? "text-emerald-600" : "text-muted-foreground")}><Activity className="size-3" />{data.executionStatus}</span>}
        </div>
      </div>
      {outputs.map((port, i) => (
        <div key={port.id} className="absolute -right-[1px] flex items-center gap-1.5" style={{ top: `${(i + 1) * 100 / (outputs.length + 1)}%`, transform: "translate(100%,-50%)" }}>
          <span className="whitespace-nowrap rounded bg-background/90 px-1 text-[10px] text-muted-foreground">{port.label}</span>
          <Handle type="source" id={port.id} position={Position.Right} className="!static !size-2.5 !translate-y-0 !border-2 !border-background !bg-primary" />
        </div>
      ))}
    </div>
  );
}
const nodeTypes = { studio: StudioNode };

function FieldEditor({ field, value, onChange, channels, categories }: {
  field: FieldDef; value: any; onChange: (v: any) => void; channels: any[]; categories: any[];
}) {
  if (field.type === "textarea" || field.type === "prompt" || field.type === "json") {
    return <Textarea value={value ?? ""} rows={field.type === "prompt" ? 7 : 3} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} className="resize-y" />;
  }
  if (field.type === "toggle") return <Switch checked={Boolean(value)} onCheckedChange={onChange} />;
  if (field.type === "number") return <Input type="number" value={value ?? field.default} onChange={(e) => onChange(Number(e.target.value))} />;
  if (field.type === "select" || field.type === "languages") {
    const options = field.options || (field.type === "languages" ? [
      { value: "en", label: "English" }, { value: "es", label: "Spanish" }, { value: "fr", label: "French" },
      { value: "de", label: "German" }, { value: "ar", label: "Arabic" }, { value: "fa", label: "Persian" },
      { value: "zh", label: "Chinese" }, { value: "ru", label: "Russian" },
    ] : []);
    return <select className="h-10 w-full rounded-md border bg-background px-3 text-sm" value={value ?? ""} onChange={(e) => onChange(e.target.value)}><option value="">Use default</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>;
  }
  if (field.type === "channels" || field.type === "categories" || field.type === "platforms") {
    const options = field.type === "channels" ? channels.map((x) => ({ value: String(x.id), label: x.title || x.username || `Channel ${x.id}` }))
      : field.type === "categories" ? categories.map((x) => ({ value: String(x.id), label: x.name }))
      : ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"].map((x) => ({ value: x, label: x === "x" ? "X" : x[0].toUpperCase() + x.slice(1) }));
    const selected: string[] = Array.isArray(value) ? value.map(String) : [];
    return <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border p-2">{options.length ? options.map((o) => <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs hover:bg-muted"><input type="checkbox" checked={selected.includes(o.value)} onChange={(e) => onChange(e.target.checked ? [...selected, o.value] : selected.filter((v) => v !== o.value))} />{o.label}</label>) : <p className="p-2 text-xs text-muted-foreground">No options available.</p>}</div>;
  }
  return <Input value={value ?? ""} placeholder={field.placeholder} onChange={(e) => onChange(e.target.value)} />;
}

const LLM_NODE_TYPES = new Set(["spam_filter", "categorize", "translate", "rewrite", "generate_content", "content_summarizer", "content_evaluator"]);

function ModelSelectionEditor({
  value,
  onChange,
  fallbackLabel,
}: {
  value: LlmSelection;
  onChange: (next: LlmSelection) => void;
  fallbackLabel: string;
}) {
  const provider = LLM_PROVIDERS.find((item) => item.id === value.provider);
  return (
    <div className="space-y-3 rounded-lg border bg-background p-3">
      <div className="space-y-1.5">
        <label className="text-xs font-medium">Provider</label>
        <select
          className="h-9 w-full rounded-md border bg-background px-2 text-xs"
          value={value.provider || ""}
          onChange={(event) => onChange({
            ...value,
            provider: event.target.value,
            model: event.target.value ? LLM_PROVIDERS.find((item) => item.id === event.target.value)?.defaultModel || "" : "",
            base_url: event.target.value === "custom" ? value.base_url || "" : "",
          })}
        >
          <option value="">{fallbackLabel}</option>
          {LLM_PROVIDERS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-medium">Model</label>
        <Input
          value={value.model || ""}
          placeholder={provider?.defaultModel || "Use the configured default"}
          onChange={(event) => onChange({ ...value, model: event.target.value })}
          className="h-9 text-xs"
        />
        <p className="text-[10px] text-muted-foreground">Leave blank to use the provider's recommended or configured default.</p>
      </div>
      {value.provider === "custom" && <div className="space-y-1.5">
        <label className="text-xs font-medium">OpenAI-compatible base URL</label>
        <Input value={value.base_url || ""} placeholder="https://api.example.com/v1" onChange={(event) => onChange({ ...value, base_url: event.target.value })} className="h-9 text-xs" />
      </div>}
      <p className="text-[10px] leading-relaxed text-muted-foreground">Uses the app's saved API key where required; Ollama is keyless. Credentials are never saved in the workflow.</p>
    </div>
  );
}

function Studio({ id }: { id: number }) {
  const router = useRouter();
  const rf = useRef<ReactFlowInstance<CanvasNode, Edge> | null>(null);
  const [flow, setFlow] = useState<FlowRow | null>(null);
  const [name, setName] = useState("");
  const [priority, setPriority] = useState(0);
  const [workflowLlm, setWorkflowLlm] = useState<LlmSelection>({});
  const [modelSettingsNodeId, setModelSettingsNodeId] = useState<string | null>(null);
  const [nodes, setNodes] = useState<CanvasNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoSaveState, setAutoSaveState] = useState<"idle" | "pending" | "saved" | "error">("idle");
  const [, setEditRevision] = useState(0);
  const editRevision = useRef(0);
  const draggingNode = useRef(false);
  const [issues, setIssues] = useState<any[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [posts, setPosts] = useState<PostOption[]>([]);
  const [channels, setChannels] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [testPost, setTestPost] = useState("");
  const [running, setRunning] = useState(false);
  const [executions, setExecutions] = useState<ExecSummary[]>([]);
  const [activeExecution, setActiveExecution] = useState<ExecDetail | null>(null);
  const [leftOpen, setLeftOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(false);
  const history = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const clipboard = useRef<CanvasNode | null>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; nodeId: string } | null>(null);

  const selectedNode = nodes.find((n) => n.id === selectedId) || null;
  const draftDiffers = Boolean(flow?.active_definition && (JSON.stringify(flow.definition) !== JSON.stringify(flow.active_definition) || flow.priority !== flow.active_priority));
  const nodeDef = selectedNode ? FLOW_NODE_MAP[selectedNode.data.type] : null;
  const filteredNodes = useMemo(() => FLOW_NODES.filter((n) =>
    (category === "all" || n.group === category) && `${n.label} ${n.description}`.toLowerCase().includes(search.toLowerCase())
  ), [category, search]);

  function markDirty() {
    editRevision.current += 1;
    setEditRevision(editRevision.current);
    setDirty(true);
    setAutoSaveState("pending");
  }
  const snap = useCallback(() => ({ nodes: structuredClone(nodes), edges: structuredClone(edges) }), [nodes, edges]);
  const commit = useCallback((nextNodes: CanvasNode[], nextEdges = edges) => {
    history.current = [...history.current.slice(-39), snap()];
    future.current = [];
    setNodes(nextNodes); setEdges(nextEdges); markDirty();
  }, [edges, snap]);

  async function load() {
    try {
      const f = await api<FlowRow>(`/flows/${id}`);
      setFlow(f); setName(f.name); setPriority(f.priority || 0);
      setWorkflowLlm(f.definition?.settings?.llm || {});
      setModelSettingsNodeId(null);
      const graph = f.definition || { nodes: [], edges: [] };
      setNodes(graph.nodes.map((n: any) => ({ ...n, type: "studio", data: { type: n.type, config: resolveConfig(n.type, n.config), label: n.label } })));
      setEdges(graph.edges.map((e: any) => ({ ...e, type: "smoothstep", animated: false })));
      editRevision.current = 0;
      setEditRevision(0);
      setDirty(false);
      setAutoSaveState("saved");
      setExecutions(f.executions || []);
      const [postData, ch, cats] = await Promise.all([
        api<any>("/posts?limit=100&status=all"), api<any[]>("/channels"), api<any[]>("/categories"),
      ]);
      setPosts(postData.items || []); setChannels(ch); setCategories(cats);
    } catch (e: any) {
      if (e instanceof UnauthorizedError) location.href = "/login";
      else toast.error(e.message || "Could not load workflow");
    }
  }
  useEffect(() => { void load(); }, [id]);
  useEffect(() => {
    const vp = flow?.definition?.viewport;
    if (vp && rf.current) {
      const viewport = { x: vp.x, y: vp.y, zoom: vp.zoom ?? 1 };
      requestAnimationFrame(() => rf.current?.setViewport(viewport, { duration: 0 }));
    }
  }, [flow?.id]);

  const onNodesChange = useCallback((changes: NodeChange<CanvasNode>[]) => {
    setNodes((current) => applyNodeChanges(changes, current) as CanvasNode[]);
    if (changes.some((c) => c.type === "remove")) markDirty();
  }, []);
  const onEdgesChange = useCallback((changes: any[]) => {
    setEdges((current) => applyEdgeChanges(changes, current));
    if (changes.some((c) => c.type === "remove")) markDirty();
  }, []);
  const onConnect = useCallback((connection: Connection) => {
    const candidate = addEdge({ ...connection, type: "smoothstep", animated: false }, edges);
    const graph = { nodes: nodes.map((n) => ({ id: n.id, type: n.data.type, config: n.data.config })), edges: candidate.map((e) => ({ source: e.source, sourceHandle: e.sourceHandle, target: e.target, targetHandle: e.targetHandle })) };
    const found = validateFlow(graph).find((i) => i.severity === "error" && i.message.toLowerCase().includes("incompatible"));
    if (found) { toast.error(found.message); return; }
    commit(nodes, candidate);
  }, [edges, nodes, commit]);

  function addNode(def: FlowNodeDefinition, position?: { x: number; y: number }) {
    if (def.isTrigger && nodes.some((n) => FLOW_NODE_MAP[n.data.type]?.isTrigger)) {
      toast.error("A workflow can have only one trigger."); return;
    }
    const p = position || rf.current?.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 }) || { x: 80 + nodes.length * 30, y: 100 + nodes.length * 30 };
    const n: CanvasNode = { id: `${def.type}_${Math.random().toString(36).slice(2, 8)}`, type: "studio", position: p, data: { type: def.type, config: structuredClone(def.defaultConfig) } };
    commit([...nodes, n]); setSelectedId(n.id); setLeftOpen(false);
  }
  const onDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    const type = event.dataTransfer.getData("application/socialbot-node");
    const def = FLOW_NODE_MAP[type];
    if (def && rf.current) addNode(def, rf.current.screenToFlowPosition({ x: event.clientX, y: event.clientY }));
  }, [nodes, commit]);
  function updateConfig(key: string, value: any) {
    if (!selectedNode) return;
    commit(nodes.map((n) => n.id === selectedNode.id ? { ...n, data: { ...n.data, config: { ...n.data.config, [key]: value } } } : n));
  }
  function undo() {
    const previous = history.current.pop(); if (!previous) return;
    future.current = [...future.current, snap()]; setNodes(previous.nodes); setEdges(previous.edges); markDirty();
  }
  function redo() {
    const next = future.current.pop(); if (!next) return;
    history.current = [...history.current, snap()]; setNodes(next.nodes); setEdges(next.edges); markDirty();
  }

  function graph(): FlowDefinition {
    const vp = rf.current?.getViewport() || { x: 0, y: 0, zoom: 1 };
    return {
      nodes: nodes.map((n) => ({ id: n.id, type: n.data.type, position: n.position, config: n.data.config, ...(n.data.label ? { label: n.data.label } : {}) })),
      edges: edges.map((e) => ({ id: e.id, source: e.source, sourceHandle: e.sourceHandle, target: e.target, targetHandle: e.targetHandle })),
      viewport: vp,
      settings: { ...(flow?.definition?.settings || {}), llm: workflowLlm },
    };
  }
  async function save(options: { quiet?: boolean } = {}): Promise<boolean> {
    const revisionAtSave = editRevision.current;
    const payload = { name, priority, definition: graph() };
    setSaving(true);
    setAutoSaveState("pending");
    try {
      const result = await api<any>(`/flows/${id}`, { method: "PATCH", body: payload });
      setFlow(result.flow); setIssues(result.issues);
      if (editRevision.current === revisionAtSave) {
        setDirty(false);
        setAutoSaveState("saved");
      } else {
        setDirty(true);
        setAutoSaveState("pending");
      }
      if (!options.quiet) toast.success("Draft saved");
      return true;
    } catch (e: any) {
      setAutoSaveState("error");
      if (!options.quiet) toast.error(e.message || "Could not save draft");
      return false;
    } finally { setSaving(false); }
  }

  useEffect(() => {
    if (!dirty || saving || draggingNode.current || autoSaveState === "error") return;
    const timer = window.setTimeout(() => { void save({ quiet: true }); }, 900);
    return () => window.clearTimeout(timer);
  }, [dirty, saving, name, priority, workflowLlm, nodes, edges, autoSaveState]);
  function validate() {
    const result = validateFlow(graph()); setIssues(result);
    const errors = result.filter((i) => i.severity === "error").length;
    if (errors) toast.error(`${errors} validation error${errors > 1 ? "s" : ""}`);
    else toast.success("Workflow is valid");
  }
  async function activate() {
    const shouldActivate = dirty || draftDiffers || flow?.status !== "active" || !flow?.enabled;
    if (dirty && !(await save())) return;
    try {
      const result = await api<any>(`/flows/${id}/activate`, { method: "POST", body: { active: shouldActivate } });
      setFlow(result.flow); toast.success(result.flow.status === "active" ? `Activated version ${result.flow.version}` : "Workflow deactivated");
    } catch (e: any) { if (e.issues) setIssues(e.issues); toast.error(e.message || "Could not change activation"); }
  }
  async function runTest() {
    if (dirty && !(await save())) return;
    setRunning(true); setActiveExecution(null);
    try {
      const post_id = Number(testPost) || undefined;
      const result = await api<any>(`/flows/${id}/execute`, { method: "POST", body: { post_id, definition: graph() } });
      toast.success(result.status === "succeeded" ? "Test completed" : `Execution ${result.status}`);
      await refreshExecutions(result.execution_id);
    } catch (e: any) {
      toast.error(e.message || "Test failed");
      await refreshExecutions();
    } finally { setRunning(false); }
  }
  async function refreshExecutions(selectId?: number) {
    try {
      const f = await api<any>(`/flows/${id}`); setExecutions(f.executions || []);
      const target = selectId || f.executions?.[0]?.id;
      if (target) setActiveExecution(await api<ExecDetail>(`/flow-executions/${target}`));
    } catch { /* keep current panel */ }
  }
  async function inspectExecution(exec: ExecSummary) {
    try { setActiveExecution(await api<ExecDetail>(`/flow-executions/${exec.id}`)); }
    catch (e: any) { toast.error(e.message || "Could not load execution"); }
  }
  async function resumeExecution() {
    if (!activeExecution) return;
    try {
      const result = await api<any>(`/flow-executions/${activeExecution.execution.id}`, { method: "POST", body: {} });
      toast.success(`Execution ${result.status}`);
      await refreshExecutions(activeExecution.execution.id);
    } catch (e: any) { toast.error(e.message || "Could not resume execution"); }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editing = Boolean(target?.closest("input, textarea, select, [contenteditable=true]"));
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z" && !editing) {
        event.preventDefault(); event.shiftKey ? redo() : undo(); return;
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "y" && !editing) {
        event.preventDefault(); redo(); return;
      }
      if (editing || !(event.metaKey || event.ctrlKey)) return;
      if (event.key.toLowerCase() === "c" && selectedNode) {
        clipboard.current = structuredClone(selectedNode); event.preventDefault();
      }
      if (event.key.toLowerCase() === "v" && clipboard.current) {
        const copied = clipboard.current;
        if (FLOW_NODE_MAP[copied.data.type]?.isTrigger && nodes.some((n) => FLOW_NODE_MAP[n.data.type]?.isTrigger)) {
          toast.error("Only one trigger is allowed per workflow."); return;
        }
        const clone: CanvasNode = { ...structuredClone(copied), id: `${copied.data.type}_${Math.random().toString(36).slice(2, 8)}`, position: { x: copied.position.x + 48, y: copied.position.y + 48 }, selected: false };
        commit([...nodes, clone]); setSelectedId(clone.id); event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [nodes, selectedNode, commit]);

  const runStates = new Map((activeExecution?.nodes || []).map((n: any) => [n.id, n.status]));
  function duplicateNode(nodeId: string) {
    const original = nodes.find((n) => n.id === nodeId);
    if (!original) return;
    if (FLOW_NODE_MAP[original.data.type]?.isTrigger && nodes.some((n) => n.id !== nodeId && FLOW_NODE_MAP[n.data.type]?.isTrigger)) {
      toast.error("Only one trigger is allowed per workflow."); return;
    }
    const clone: CanvasNode = { ...structuredClone(original), id: `${original.data.type}_${Math.random().toString(36).slice(2, 8)}`, position: { x: original.position.x + 48, y: original.position.y + 48 }, selected: false };
    commit([...nodes, clone]); setSelectedId(clone.id); setContextMenu(null);
  }
  const renderedNodes = nodes.map((n) => ({ ...n, data: { ...n.data, executionStatus: runStates.get(n.id) as string | undefined } }));
  const issueForNode = (nodeId: string) => issues?.filter((i) => i.nodeId === nodeId) || [];

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background">
      {/* Toolbar */}
      <div className="z-10 flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2 sm:px-4">
        <Button variant="ghost" size="icon" asChild aria-label="Back to workflows"><Link href="/workflow"><ArrowLeft className="size-4" /></Link></Button>
        <div className="min-w-[180px] flex-1 sm:max-w-xs">
          <Input aria-label="Workflow name" value={name} onChange={(e) => { setName(e.target.value); markDirty(); }} className="h-8 border-transparent bg-transparent px-2 font-semibold focus-visible:border-input" />
          <p className={cn("px-2 text-[10px]", autoSaveState === "error" ? "text-destructive" : "text-muted-foreground")}>
            {saving || autoSaveState === "pending" && dirty
              ? "Saving changes…"
              : autoSaveState === "error"
                ? "Auto-save failed · retrying on next edit"
                : dirty
                  ? "Unsaved changes"
                  : draftDiffers
                    ? `Draft saved · active v${flow?.version}`
                    : flow?.status === "active" && flow.enabled
                      ? `Active · v${flow.version}`
                      : autoSaveState === "saved" ? "Draft saved" : "Draft"}
          </p>
        </div>
        <span className={cn("hidden h-2 w-2 rounded-full sm:block", dirty ? "bg-amber-500" : "bg-emerald-500")} title={dirty ? "Unsaved changes" : "Saved"} />
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" size="icon" onClick={undo} title="Undo"><Undo2 className="size-4" /></Button>
          <Button variant="ghost" size="icon" onClick={redo} title="Redo"><Redo2 className="size-4" /></Button>
          <Button variant="outline" size="sm" onClick={validate}><CircleCheck className="mr-1.5 size-4" />Validate</Button>
          <Button variant="outline" size="sm" onClick={() => { void save(); }} disabled={!dirty || saving}>{saving ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Save className="mr-1.5 size-4" />}Save</Button>
          <Button size="sm" onClick={runTest} disabled={running}>{running ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Play className="mr-1.5 size-4" />}Test</Button>
          <Button size="sm" variant={flow?.status === "active" && flow.enabled && !draftDiffers && !dirty ? "secondary" : "default"} onClick={activate}>{flow?.status === "active" && flow.enabled && !draftDiffers && !dirty ? <X className="mr-1.5 size-4" /> : <Zap className="mr-1.5 size-4" />}{dirty || draftDiffers ? "Activate draft" : flow?.status === "active" && flow.enabled ? "Deactivate" : "Activate"}</Button>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1">
        {/* Node Library */}
        <aside className={cn("w-64 shrink-0 flex-col border-r bg-card", leftOpen ? "absolute inset-y-0 left-0 z-20 flex shadow-xl md:static md:z-auto md:shadow-none" : "hidden md:flex")}>
          <div className="border-b p-3"><p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Node library</p><div className="relative"><Search className="absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" /><Input value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" placeholder="Search nodes" /></div></div>
          <div className="flex gap-1 overflow-x-auto border-b p-2">
            <button onClick={() => setCategory("all")} className={cn("whitespace-nowrap rounded px-2 py-1 text-[10px]", category === "all" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>All</button>
            {FLOW_CATEGORIES.filter((c) => FLOW_NODES.some((n) => n.group === c.id)).map((c) => <button key={c.id} onClick={() => setCategory(c.id)} className={cn("whitespace-nowrap rounded px-2 py-1 text-[10px]", category === c.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{c.label}</button>)}
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {filteredNodes.map((def) => { const Icon = ICONS[def.icon] || Workflow; return <button key={def.type} draggable onDragStart={(e) => e.dataTransfer.setData("application/socialbot-node", def.type)} onClick={() => addNode(def)} className="flex w-full items-start gap-2.5 rounded-lg p-2 text-left hover:bg-muted">
              <span className="grid size-8 shrink-0 place-items-center rounded-md bg-primary/10 text-primary"><Icon className="size-4" /></span><span className="min-w-0"><span className="block text-xs font-medium">{def.label}</span><span className="mt-0.5 line-clamp-2 block text-[10px] leading-snug text-muted-foreground">{def.description}</span></span><Plus className="ml-auto mt-1 size-3 shrink-0 text-muted-foreground" />
            </button>; })}
            {!filteredNodes.length && <p className="p-3 text-xs text-muted-foreground">No matching nodes.</p>}
          </div>
          <div className="border-t p-3 text-[10px] leading-relaxed text-muted-foreground">Drag a node onto the canvas or click to add. These node types currently have working SocialBot handlers.</div>
        </aside>

        {/* Canvas */}
        <main className="relative min-w-0 flex-1" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
          <div className="absolute left-2 top-2 z-10 flex gap-1 lg:hidden">
            <Button variant="secondary" size="icon" className="size-8 shadow" onClick={() => setLeftOpen((v) => !v)} aria-label="Toggle node library"><Workflow className="size-4" /></Button>
            <Button variant="secondary" size="icon" className="size-8 shadow" onClick={() => setRightOpen((v) => !v)} aria-label="Toggle configuration"><MoreHorizontal className="size-4" /></Button>
          </div>
          <ReactFlow<CanvasNode, Edge>
            nodes={renderedNodes} edges={edges} nodeTypes={nodeTypes}
            onInit={(instance) => { rf.current = instance; const vp = flow?.definition?.viewport; if (vp) setTimeout(() => instance.setViewport({ x: vp.x, y: vp.y, zoom: vp.zoom ?? 1 }, { duration: 0 }), 0); }}
            onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
            onNodeDragStart={() => { draggingNode.current = true; history.current = [...history.current.slice(-39), snap()]; future.current = []; }}
            onNodeDragStop={() => { draggingNode.current = false; markDirty(); }}
            onMoveEnd={(event) => { if (event) markDirty(); }}
            onNodeClick={(_, node) => { setSelectedId(node.id); setRightOpen(true); setContextMenu(null); }} onPaneClick={() => { setSelectedId(null); setContextMenu(null); }}
            onNodeContextMenu={(event, node) => { event.preventDefault(); setSelectedId(node.id); setContextMenu({ x: event.clientX, y: event.clientY, nodeId: node.id }); }}
            onBeforeDelete={async () => { history.current = [...history.current.slice(-39), snap()]; future.current = []; markDirty(); return true; }}
            fitView proOptions={{ hideAttribution: true }} snapToGrid snapGrid={[16, 16]} deleteKeyCode={["Backspace", "Delete"]}
            isValidConnection={(connection) => {
              const source = nodes.find((n) => n.id === connection.source); const target = nodes.find((n) => n.id === connection.target);
              const out = FLOW_NODE_MAP[source?.data.type || ""]?.outputs.find((p) => p.id === connection.sourceHandle);
              const input = FLOW_NODE_MAP[target?.data.type || ""]?.inputs.find((p) => p.id === connection.targetHandle);
              return Boolean(out && input && (out.data === "any" || input.data === "any" || out.data === input.data));
            }}
            defaultEdgeOptions={{ type: "smoothstep", style: { strokeWidth: 2 } }}
            className="bg-background" colorMode="system"
          >
            <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
            <Controls position="bottom-left" />
            <MiniMap position="bottom-right" pannable zoomable nodeColor={(n) => FLOW_NODE_MAP[(n.data as CanvasNodeData)?.type]?.category === "trigger" ? "#0ea5e9" : "#8b5cf6"} />
          </ReactFlow>
          {nodes.length === 0 && <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center"><div className="rounded-2xl border bg-card/95 p-6 text-center shadow-lg"><Workflow className="mx-auto size-8 text-primary" /><p className="mt-2 font-semibold">Start with a trigger</p><p className="mt-1 text-xs text-muted-foreground">Drag a node from the library or pick a template.</p></div></div>}
        </main>

        {/* Configuration panel */}
        <aside className={cn("w-72 shrink-0 flex-col border-l bg-card", rightOpen ? "absolute inset-y-0 right-0 z-20 flex shadow-xl lg:static lg:z-auto lg:shadow-none" : "hidden lg:flex")}>
          <div className="border-b px-4 py-3"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Configuration</p></div>
          {selectedNode && nodeDef ? <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="mb-4 flex items-start gap-3"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Workflow className="size-4" /></span><div><p className="font-semibold">{nodeDef.label}</p><p className="mt-1 text-xs text-muted-foreground">{nodeDef.description}</p></div></div>
            <div className="mb-4 rounded-lg bg-muted/60 p-3"><p className="text-[10px] font-semibold uppercase text-muted-foreground">Ports</p><p className="mt-1 text-xs">Input: {nodeDef.inputs.map((p) => p.label).join(", ") || "none"}</p><p className="mt-1 text-xs">Output: {nodeDef.outputs.map((p) => p.label).join(", ") || "terminal"}</p></div>
            {LLM_NODE_TYPES.has(selectedNode.data.type) && <div className="mb-4 space-y-2">
              <Button type="button" variant="outline" size="sm" className="h-8 w-full justify-start" onClick={() => setModelSettingsNodeId((current) => current === selectedNode.id ? null : selectedNode.id)}>
                <Settings2 className="mr-2 size-3.5" />{modelSettingsNodeId === selectedNode.id ? "Hide model customization" : "Customize provider & model"}
                {(selectedNode.data.config._llm?.provider || selectedNode.data.config._llm?.model) && <span className="ml-auto text-[10px] text-primary">Override active</span>}
              </Button>
              {modelSettingsNodeId === selectedNode.id && <>
                <ModelSelectionEditor value={selectedNode.data.config._llm || {}} onChange={(value) => updateConfig("_llm", value)} fallbackLabel="Use workflow default" />
                {(selectedNode.data.config._llm?.provider || selectedNode.data.config._llm?.model || selectedNode.data.config._llm?.base_url) && <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-[10px]" onClick={() => updateConfig("_llm", null)}>Reset to workflow default</Button>}
              </>}
            </div>}
            {nodeDef.fields.map((field) => <div key={field.key} className="mb-4 space-y-1.5"><label className="text-xs font-medium">{field.label}{field.required && <span className="text-destructive"> *</span>}</label><FieldEditor field={field} value={selectedNode.data.config[field.key] ?? field.default} onChange={(value) => updateConfig(field.key, value)} channels={channels} categories={categories} />{field.help && <p className="text-[10px] leading-relaxed text-muted-foreground">{field.help}</p>}</div>)}
            {!nodeDef.fields.length && <p className="text-xs text-muted-foreground">No configuration required.</p>}
            {issueForNode(selectedNode.id).map((issue, i) => <p key={i} className="mt-2 flex gap-1 text-xs text-destructive"><CircleAlert className="size-3.5 shrink-0" />{issue.message}</p>)}
            <Button variant="outline" size="sm" className="mt-4 w-full" onClick={() => { commit(nodes.filter((n) => n.id !== selectedNode.id), edges.filter((e) => e.source !== selectedNode.id && e.target !== selectedNode.id)); setSelectedId(null); }}><Trash2 className="mr-2 size-3.5" />Delete node</Button>
          </div> : <div className="space-y-4 p-4"><div><p className="font-semibold">Workflow settings</p><p className="mt-1 text-xs text-muted-foreground">Graph selection runs the highest-priority active channel match first. Legacy automations keep their existing priority and merge behavior.</p></div><div className="space-y-2"><div><p className="text-xs font-medium">Default provider & model</p><p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">Used by every AI node unless a node-specific override is set. Leave both defaults to use Workflow Settings → Model connection.</p></div><ModelSelectionEditor value={workflowLlm} onChange={(value) => { setWorkflowLlm(value); markDirty(); }} fallbackLabel="Use app model connection" /></div><div className="space-y-1.5"><label className="text-xs font-medium">Priority</label><Input type="number" min={-1000} max={1000} value={priority} onChange={(e) => { setPriority(Math.max(-1000, Math.min(1000, Number(e.target.value) || 0))); markDirty(); }} /><p className="text-[10px] text-muted-foreground">Higher priority wins when active graph triggers overlap.</p></div><div className="rounded-lg bg-muted/60 p-3 text-[10px] leading-relaxed text-muted-foreground">Draft edits never change the active production graph until you activate the draft. Executions keep their own definition snapshot, including model defaults.</div></div>}
        </aside>
      </div>

      {/* Execution panel */}
      <section className="max-h-[230px] shrink-0 overflow-hidden border-t bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4">
          <Activity className="size-4 text-primary" /><span className="text-xs font-semibold">Executions</span>
          <div className="ml-auto flex items-center gap-2">
            <select value={testPost} onChange={(e) => setTestPost(e.target.value)} className="h-8 max-w-[220px] rounded-md border bg-background px-2 text-xs"><option value="">Manual input only</option>{posts.map((p) => <option key={p.id} value={p.id}>#{p.id} · {p.title.slice(0, 38)}</option>)}</select>
            {activeExecution?.execution.status === "queued" && <Button variant="outline" size="sm" onClick={resumeExecution}><Play className="mr-1.5 size-3.5" />Resume</Button>}
            <Button variant="ghost" size="sm" onClick={() => refreshExecutions()}><Clock3 className="mr-1.5 size-3.5" />History {executions.length ? `(${executions.length})` : ""}</Button>
          </div>
        </div>
        <div className="grid max-h-[178px] min-h-[118px] grid-cols-1 overflow-y-auto lg:grid-cols-[250px_1fr]">
          <div className="border-b p-2 lg:border-b-0 lg:border-r">
            {executions.length ? executions.slice(0, 8).map((exec: any) => <button key={exec.id} onClick={() => inspectExecution(exec)} className={cn("flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted", activeExecution?.execution.id === exec.id && "bg-muted")}>
              {exec.status === "succeeded" ? <CircleCheck className="size-3.5 text-emerald-600" /> : exec.status === "failed" ? <CircleAlert className="size-3.5 text-destructive" /> : <Loader2 className="size-3.5 text-amber-500" />}
              <span className="flex-1">Run #{exec.id}</span><span className="text-muted-foreground">{exec.status}</span>
            </button>) : <p className="p-2 text-xs text-muted-foreground">No runs yet. Choose a post and press Test.</p>}
          </div>
          <div className="min-w-0 overflow-auto p-3 text-xs">
            {activeExecution ? <>
              <div className="mb-2 flex flex-wrap items-center gap-2"><span className="font-semibold">Run #{activeExecution.execution.id}</span><span className="rounded-full bg-muted px-2 py-0.5">{activeExecution.execution.status}</span>{activeExecution.execution.error && <span className="text-destructive">{activeExecution.execution.error}</span>}</div>
              <div className="flex gap-2 overflow-x-auto pb-2">{activeExecution.nodes.map((n: any) => <button key={n.id} onClick={() => setSelectedId(n.id)} className="min-w-[120px] rounded-lg border p-2 text-left hover:border-primary"><span className="font-medium">{FLOW_NODE_MAP[n.type]?.label || n.type}</span><span className={cn("mt-1 block", n.status === "failed" ? "text-destructive" : n.status === "succeeded" ? "text-emerald-600" : "text-muted-foreground")}>{n.status} · {n.duration_ms ?? 0} ms</span>{n.error && <span className="mt-1 block line-clamp-2 text-destructive">{n.error}</span>}</button>)}</div>
              {selectedId && activeExecution.nodes.find((n: any) => n.id === selectedId) && (() => { const run = activeExecution.nodes.find((n: any) => n.id === selectedId); return <div className="grid gap-2 md:grid-cols-2"><div><p className="mb-1 text-[10px] font-semibold uppercase text-muted-foreground">Input</p><pre className="max-h-20 overflow-auto rounded bg-muted p-2 text-[10px]">{JSON.stringify(run.input, null, 2)}</pre></div><div><p className="mb-1 text-[10px] font-semibold uppercase text-muted-foreground">Output</p><pre className="max-h-20 overflow-auto rounded bg-muted p-2 text-[10px]">{JSON.stringify(run.output, null, 2)}</pre></div></div>; })()}
            </> : <p className="text-muted-foreground">Select a run to inspect node status, output, and errors.</p>}
          </div>
        </div>
      </section>
      {contextMenu && <div className="fixed z-50 min-w-36 rounded-lg border bg-popover p-1 shadow-xl" style={{ left: contextMenu.x, top: contextMenu.y }} onMouseLeave={() => setContextMenu(null)}>
        <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs hover:bg-muted" onClick={() => duplicateNode(contextMenu.nodeId)}><Copy className="size-3.5" />Duplicate node</button>
        <button className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-xs text-destructive hover:bg-muted" onClick={() => { const idToDelete = contextMenu.nodeId; commit(nodes.filter((n) => n.id !== idToDelete), edges.filter((e) => e.source !== idToDelete && e.target !== idToDelete)); setSelectedId(null); setContextMenu(null); }}><Trash2 className="size-3.5" />Delete node</button>
      </div>}
      {issues && issues.length > 0 && <div className="fixed bottom-3 right-3 z-20 max-w-md rounded-xl border bg-card p-3 shadow-xl"><div className="flex items-center gap-2 text-xs font-semibold"><CircleAlert className="size-4 text-amber-500" />Validation results</div><div className="mt-2 max-h-36 space-y-1 overflow-auto">{issues.map((issue, i) => <p key={i} className={cn("text-xs", issue.severity === "error" ? "text-destructive" : "text-muted-foreground")}>{issue.message}</p>)}</div><button className="absolute right-2 top-2" onClick={() => setIssues(null)}><X className="size-3.5" /></button></div>}
    </div>
  );
}

export default function FlowEditorPage() {
  const params = useParams<{ id: string }>();
  const id = Number(params.id);
  if (!Number.isFinite(id)) return <p className="p-6">Invalid workflow id.</p>;
  return <ReactFlowProvider><Studio id={id} /></ReactFlowProvider>;
}
