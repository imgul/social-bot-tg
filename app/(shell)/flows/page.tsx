"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Activity, ArrowUpRight, Copy, Loader2, Plus, Search, Trash2, Workflow, X } from "lucide-react";
import { api, UnauthorizedError } from "@/lib/client";
import { FLOW_TEMPLATES } from "@/lib/flow/templates";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Flow = {
  id: number;
  name: string;
  status: string;
  enabled: boolean;
  version: number;
  priority: number;
  trigger_type: string;
  updated_at: string;
  last_execution?: { id: number; status: string; started_at: string } | null;
};

export default function FlowsPage() {
  const [flows, setFlows] = useState<Flow[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);

  async function load() {
    try {
      setFlows(await api<Flow[]>("/flows"));
    } catch (e: any) {
      if (e instanceof UnauthorizedError) location.href = "/login";
      else toast.error(e.message || "Could not load workflows");
    }
  }
  useEffect(() => { void load(); }, []);

  const filtered = useMemo(() => flows.filter((f) => f.name.toLowerCase().includes(query.toLowerCase())), [flows, query]);

  async function createFrom(definition: any, name: string) {
    setBusy(true);
    try {
      const result = await api<{ id: number }>("/flows", { method: "POST", body: { name, definition } });
      location.href = `/workflow/${result.id}`;
    } catch (e: any) {
      toast.error(e.message || "Could not create workflow");
      setBusy(false);
    }
  }
  async function duplicate(flow: Flow) {
    const result = await api<any>(`/flows/${flow.id}`);
    const created = await api<{ id: number }>("/flows", {
      method: "POST",
      body: { name: `${flow.name} copy`, definition: result.definition },
    });
    toast.success("Workflow duplicated");
    location.href = `/workflow/${created.id}`;
  }
  async function remove(flow: Flow) {
    if (!confirm(`Delete “${flow.name}”? Its execution history will also be deleted.`)) return;
    try {
      await api(`/flows/${flow.id}`, { method: "DELETE" });
      setFlows((current) => current.filter((item) => item.id !== flow.id));
      toast.success("Workflow deleted");
    } catch (e: any) { toast.error(e.message || "Could not delete workflow"); }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-muted-foreground"><Workflow className="size-4" /> Workflow Studio</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">Visual automations</h1>
          <p className="mt-1 text-sm text-muted-foreground">Build SocialBot-native content pipelines. Legacy routing workflows remain unchanged.</p>
          <Link href="/workflow/settings" className="mt-2 inline-flex text-xs font-medium text-primary hover:underline">Legacy pipeline, prompts & model settings →</Link>
        </div>
        <Button onClick={() => setShowTemplates((v) => !v)} disabled={busy}>
          {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}
          New workflow
        </Button>
      </header>

      {showTemplates && (
        <Card>
          <CardContent className="p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between">
              <div><h2 className="font-semibold">Start from a template</h2><p className="text-sm text-muted-foreground">Only implemented nodes are included.</p></div>
              <Button variant="ghost" size="icon" aria-label="Close templates" onClick={() => setShowTemplates(false)}><X className="size-4" /></Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <button onClick={() => createFrom({ nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }, "Untitled workflow")} className="rounded-xl border border-dashed bg-background p-4 text-left transition hover:border-primary/50 hover:bg-muted/40">
                <span className="font-medium">Blank canvas</span><p className="mt-2 text-xs leading-relaxed text-muted-foreground">Start with an empty editor and compose your own graph.</p><span className="mt-4 inline-flex items-center text-xs font-medium text-primary">Create <Plus className="ml-1 size-3" /></span>
              </button>
              {FLOW_TEMPLATES.map((t) => (
                <button key={t.id} onClick={() => createFrom(t.definition, t.name)} className="rounded-xl border bg-background p-4 text-left transition hover:border-primary/50 hover:bg-muted/40">
                  <span className="font-medium">{t.name}</span>
                  <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{t.description}</p>
                  <span className="mt-4 inline-flex items-center text-xs font-medium text-primary">Create <ArrowUpRight className="ml-1 size-3" /></span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-sm"><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search workflows" className="pl-9" /></div>
        <span className="text-xs text-muted-foreground">{flows.length} workflow{flows.length === 1 ? "" : "s"}</span>
      </div>

      <div className="grid gap-3">
        {filtered.map((flow) => (
          <Card key={flow.id} className="overflow-hidden">
            <CardContent className="flex flex-wrap items-center gap-4 p-4">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Workflow className="size-5" /></div>
              <div className="min-w-0 flex-1">
                <Link href={`/workflow/${flow.id}`} className="font-medium hover:text-primary">{flow.name}</Link>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <span className={`rounded-full px-2 py-0.5 ${flow.status === "active" && flow.enabled ? "bg-emerald-500/10 text-emerald-600" : "bg-muted"}`}>{flow.status === "active" && flow.enabled ? "Active v" + flow.version : "Draft"}</span>
                  <span>{flow.trigger_type.replaceAll("_", " ")}</span>
                  <span>Priority {flow.priority || 0}</span>
                  {flow.last_execution && <span className="inline-flex items-center gap-1"><Activity className="size-3" /> Last run: {flow.last_execution.status}</span>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => duplicate(flow)}><Copy className="mr-1.5 size-3.5" /> Duplicate</Button>
                <Button variant="ghost" size="icon" aria-label="Delete workflow" onClick={() => remove(flow)}><Trash2 className="size-4" /></Button>
                <Button variant="ghost" size="icon" asChild aria-label="Open workflow"><Link href={`/workflow/${flow.id}`}><ArrowUpRight className="size-4" /></Link></Button>
              </div>
            </CardContent>
          </Card>
        ))}
        {!filtered.length && (
          <Card><CardContent className="flex flex-col items-center py-14 text-center">
            <Workflow className="size-8 text-muted-foreground" />
            <p className="mt-3 font-medium">{query ? "No matching workflows" : "Your Studio is ready"}</p>
            <p className="mt-1 max-w-md text-sm text-muted-foreground">{query ? "Try another search." : "Choose a SocialBot template to start. Existing automations and production pipeline are unaffected."}</p>
            {!query && <Button className="mt-4" onClick={() => setShowTemplates(true)}><Plus className="mr-2 size-4" /> Browse templates</Button>}
          </CardContent></Card>
        )}
      </div>
    </div>
  );
}
