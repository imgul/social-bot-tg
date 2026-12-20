"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, ChevronDown, Plus, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState, FormSkeleton } from "@/components/async-state";
import { api, UnauthorizedError } from "@/lib/client";
import { STAGE_KEYS } from "@/lib/pipeline/plan";
import { cn } from "@/lib/utils";

type Stage = {
  id: number;
  key: string;
  name: string;
  enabled: boolean;
  position: number;
  prompt: string | null;
  config: Record<string, any>;
};

type Workflow = {
  name: string;
  description: string;
  settings: { auto_approve?: boolean; auto_publish?: boolean; target_language?: string };
  stages: Stage[];
};

const PLATS = ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"];
const PLAT_LABEL: Record<string, string> = {
  blog: "Blog", x: "X / Twitter", linkedin: "LinkedIn",
  whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook",
};

const SECTION_LABEL = "text-[11px] font-medium uppercase tracking-wider text-muted-foreground";

export default function WorkflowPage() {
  const [wf, setWf] = useState<Workflow | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      setWf(await api<Workflow>("/workflow"));
      setLoadError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        window.location.href = "/login";
        return;
      }
      setLoadError(ex?.message || "The server returned an error.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (!wf) {
    return (
      <div className="space-y-5">
        <PageHeader dirty={false} onSave={null} saving={false} />
        {loadError ? (
          <ErrorState what="the workflow" error={loadError} onRetry={load} />
        ) : (
          <FormSkeleton fields={6} />
        )}
      </div>
    );
  }

  function patch(mut: (w: Workflow) => void) {
    setWf((prev) => {
      if (!prev) return prev;
      const next = JSON.parse(JSON.stringify(prev)) as Workflow;
      mut(next);
      return next;
    });
    setDirty(true);
  }

  async function save() {
    if (!wf) return;
    setSaving(true);
    try {
      await api("/workflow", {
        method: "PUT",
        body: {
          stages: wf.stages.map((s) => ({
            id: s.id,
            enabled: s.enabled,
            prompt: s.prompt,
            config: s.config,
            position: s.position,
          })),
          settings: wf.settings,
        },
      });
      setDirty(false);
      toast.success("Workflow saved");
    } catch (ex: any) {
      toast.error(
        ex instanceof UnauthorizedError
          ? "Your session expired. Sign in again."
          : `Couldn't save the workflow: ${ex.message}`
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader dirty={dirty} onSave={save} saving={saving} />

      <AutomationsSection />

      <Card>
        <CardContent className="p-5 space-y-4">
          <h3 className={SECTION_LABEL}>Global settings</h3>
          <div className="flex flex-col gap-3">
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <Switch
                checked={!!wf.settings.auto_approve}
                onCheckedChange={(v) => patch((w) => (w.settings.auto_approve = v))}
              />
              Auto-approve posts that pass the filter
            </label>
            <label className="flex items-center gap-2.5 text-sm cursor-pointer">
              <Switch
                checked={!!wf.settings.auto_publish}
                onCheckedChange={(v) => patch((w) => (w.settings.auto_publish = v))}
              />
              Auto-publish approved posts (no manual send)
            </label>
            <div className="flex items-center gap-3 text-sm">
              <Label htmlFor="wf-target">Target language for output</Label>
              <select
                id="wf-target"
                name="target_language"
                className="h-9 rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-1 ring-ring"
                value={wf.settings.target_language || "en"}
                onChange={(e) => patch((w) => (w.settings.target_language = e.target.value))}
                aria-label="Target language for output"
              >
                {["en", "fa", "ar", "ru", "es", "de", "zh", "hi"].map((l) => (
                  <option key={l} value={l} className="bg-card">
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-3">
        {wf.stages.map((s, i) => (
          <Card key={s.id}>
            <div className="w-full flex items-center gap-3 px-5 py-4">
              <button
                className="flex flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-1 ring-ring rounded"
                onClick={() => setExpanded(expanded === s.id ? null : s.id)}
                aria-expanded={expanded === s.id}
              >
                <span className="w-7 h-7 rounded-full bg-primary/15 text-primary flex items-center justify-center text-xs font-semibold tnum shrink-0">
                  {i + 1}
                </span>
                <span className="flex-1 font-medium">
                  {s.name}{" "}
                  <span className="text-muted-foreground font-mono text-xs ml-1">{s.key}</span>
                </span>
                <ChevronDown
                  className={cn(
                    "size-4 text-muted-foreground transition-transform",
                    expanded === s.id && "rotate-180"
                  )}
                  aria-hidden
                />
              </button>
              <Switch
                checked={s.enabled}
                onCheckedChange={() =>
                  patch((w) => {
                    const st = w.stages.find((x) => x.id === s.id);
                    if (st) st.enabled = !st.enabled;
                  })
                }
                aria-label={`${s.enabled ? "Disable" : "Enable"} ${s.name} stage`}
              />
            </div>

            {expanded === s.id && (
              <CardContent className="border-t space-y-4">
                {s.prompt ? (
                  <div>
                    <Label className={SECTION_LABEL} htmlFor={`wf-prompt-${s.id}`}>Prompt template</Label>
                    <Textarea
                      id={`wf-prompt-${s.id}`}
                      name={`prompt_${s.key}`}
                      rows={8}
                      className="mt-1.5 font-mono text-xs"
                      value={s.prompt}
                      onChange={(e) =>
                        patch((w) => {
                          const st = w.stages.find((x) => x.id === s.id);
                          if (st) st.prompt = e.target.value;
                        })
                      }
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Variables depend on the stage: {"{text}"}, {"{channel}"}, {"{cats}"}, {"{target}"} …
                    </p>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    This stage has no prompt — it uses its config only.
                  </p>
                )}

                {s.key === "generate" && (
                  <div>
                    <Label className={SECTION_LABEL}>Platforms</Label>
                    <div className="flex gap-2 flex-wrap mt-1.5">
                      {PLATS.map((p) => {
                        const on = (s.config.platforms || PLATS).includes(p);
                        return (
                          <button
                            key={p}
                            className={cn(
                              "px-3 py-1.5 rounded-full text-xs font-medium border transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring",
                              on
                                ? "bg-primary/15 text-primary border-primary/60"
                                : "bg-secondary text-muted-foreground border-transparent row-hover"
                            )}
                            aria-pressed={on}
                            onClick={() =>
                              patch((w) => {
                                const st = w.stages.find((x) => x.id === s.id);
                                if (!st) return;
                                const cur = new Set(st.config.platforms || PLATS);
                                cur.has(p) ? cur.delete(p) : cur.add(p);
                                st.config.platforms = [...cur];
                              })
                            }
                          >
                            {PLAT_LABEL[p]}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {s.key === "translate" && (
                  <div>
                    <Label className={SECTION_LABEL} htmlFor={`wf-lang-${s.id}`}>Stage target language</Label>
                    <Input
                      id={`wf-lang-${s.id}`}
                      name={`target_language_${s.key}`}
                      className="mt-1.5 w-40"
                      value={s.config.target_language || ""}
                      placeholder="en"
                      onChange={(e) =>
                        patch((w) => {
                          const st = w.stages.find((x) => x.id === s.id);
                          if (st) st.config.target_language = e.target.value;
                        })
                      }
                    />
                  </div>
                )}

                {s.key === "filter" && (
                  <div>
                    <Label className={SECTION_LABEL} htmlFor={`wf-score-${s.id}`}>Min score to keep (0–1)</Label>
                    <Input
                      id={`wf-score-${s.id}`}
                      name={`min_score_${s.key}`}
                      type="number"
                      step="0.05"
                      min="0"
                      max="1"
                      className="mt-1.5 w-32"
                      value={s.config.min_score ?? 0.3}
                      onChange={(e) =>
                        patch((w) => {
                          const st = w.stages.find((x) => x.id === s.id);
                          if (st) st.config.min_score = parseFloat(e.target.value) || 0;
                        })
                      }
                    />
                  </div>
                )}

                {s.key === "publish" && (
                  <div>
                    <Label className={SECTION_LABEL} htmlFor={`wf-mode-${s.id}`}>Mode</Label>
                    <select
                      id={`wf-mode-${s.id}`}
                      name={`mode_${s.key}`}
                      className="mt-1.5 h-9 rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-1 ring-ring"
                      value={s.config.mode || "manual"}
                      onChange={(e) =>
                        patch((w) => {
                          const st = w.stages.find((x) => x.id === s.id);
                          if (st) st.config.mode = e.target.value;
                        })
                      }
                      aria-label="Publish mode"
                    >
                      <option value="manual" className="bg-card">Manual — approve first</option>
                      <option value="auto" className="bg-card">Auto — publish immediately</option>
                    </select>
                  </div>
                )}
              </CardContent>
            )}
          </Card>
        ))}
      </div>

      <ModelSection />
    </div>
  );
}

function PageHeader({
  dirty,
  onSave,
  saving,
}: {
  dirty: boolean;
  onSave: (() => void) | null;
  saving: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 flex-wrap">
      <div>
        <h1 className="text-2xl font-bold">Workflow</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Tune the pipeline: stages, prompts, and publishing behavior.
        </p>
      </div>
      <div className="flex items-center gap-3">
        {dirty && (
          <span className="text-xs text-amber-700 dark:text-amber-400" role="status">
            Unsaved changes
          </span>
        )}
        {onSave && (
          <Button onClick={onSave} disabled={!dirty || saving}>
            {saving ? "Saving…" : "Save workflow"}
          </Button>
        )}
      </div>
    </div>
  );
}


const LLM_PRESETS: { id: string; label: string; base_url: string; model: string }[] = [
  { id: "openai", label: "OpenAI", base_url: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { id: "openrouter", label: "OpenRouter", base_url: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { id: "groq", label: "Groq", base_url: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  { id: "deepseek", label: "DeepSeek", base_url: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  { id: "gemini", label: "Google Gemini", base_url: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.5-flash" },
  { id: "ollama", label: "Ollama (local)", base_url: "http://localhost:11434/v1", model: "llama3.2" },
  { id: "custom", label: "Custom (OpenAI-compatible)", base_url: "", model: "" },
];

function ModelSection() {
  const [status, setStatus] = useState<{ available: boolean; model: string | null; source: string } | null>(null);
  const [form, setForm] = useState({
    preset: "openai",
    base_url: "",
    model: "",
    api_key: "",
    temperature: 0.4,
    api_key_set: false,
  });
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function load() {
    try {
      const s = await api<any>("/settings/llm");
      setStatus({ available: s.available, model: s.model, source: s.source });
      setForm((f) => ({
        ...f,
        base_url: s.form.base_url,
        model: s.form.model,
        temperature: s.form.temperature ?? 0.4,
        api_key_set: s.form.api_key_set,
      }));
      setLoadError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        window.location.href = "/login";
        return;
      }
      setLoadError(ex?.message || "Couldn't load model settings.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  function pickPreset(id: string) {
    const preset = LLM_PRESETS.find((x) => x.id === id);
    if (!preset) return;
    setForm((f) => ({
      ...f,
      preset: id,
      base_url: preset.base_url || f.base_url,
      model: preset.model || f.model,
    }));
  }

  async function save() {
    setBusy("save");
    setTest(null);
    try {
      const s = await api<any>("/settings/llm", {
        method: "POST",
        body: {
          base_url: form.base_url.trim(),
          model: form.model.trim(),
          api_key: form.api_key.trim(),
          temperature: Number(form.temperature),
        },
      });
      setStatus({ available: s.available, model: s.model, source: s.source });
      setForm((f) => ({ ...f, api_key: "", api_key_set: s.form.api_key_set }));
      toast.success("Model settings saved");
    } catch (ex: any) {
      toast.error(
        ex instanceof UnauthorizedError
          ? "Your session expired. Sign in again."
          : `Couldn't save: ${ex.message}`
      );
    } finally {
      setBusy(null);
    }
  }

  async function runTest() {
    setBusy("test");
    setTest(null);
    try {
      const r = await api<any>("/settings/llm", {
        method: "POST",
        body: {
          action: "test",
          draft: {
            base_url: form.base_url.trim(),
            model: form.model.trim(),
            api_key: form.api_key.trim(),
            temperature: Number(form.temperature),
          },
        },
      });
      setTest(
        r.ok
          ? { ok: true, text: `${r.model} responded in ${r.latencyMs} ms` }
          : { ok: false, text: r.error || "Test failed" }
      );
    } catch (ex: any) {
      setTest({ ok: false, text: ex?.message || "Test failed" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardContent className="p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold">Model connection</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Connect an OpenAI-compatible API for filtering, categorizing, translating, rewriting,
            and generating. Without a key the pipeline runs in heuristic mode.
          </p>
        </div>

        {loadError ? (
          <ErrorState what="model settings" error={loadError} onRetry={load} />
        ) : !status ? (
          <FormSkeleton fields={3} />
        ) : (
          <div className="space-y-4">
            <div
              className="flex items-center gap-2 text-sm rounded-md border px-3 py-2"
              role="status"
              aria-live="polite"
            >
              <span
                className={cn(
                  "size-1.5 rounded-full shrink-0",
                  status.available ? "bg-emerald-500" : "bg-amber-500"
                )}
                aria-hidden
              />
              <span>
                {status.available ? (
                  <>
                    Connected — <span className="font-medium">{status.model}</span>{" "}
                    <span className="text-muted-foreground">
                      ({status.source === "settings" ? "saved settings" : "environment"})
                    </span>
                  </>
                ) : (
                  "Heuristic mode — no API key configured"
                )}
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label className={SECTION_LABEL} htmlFor="llm-preset">
                  Provider
                </Label>
                <select
                  id="llm-preset"
                  className="mt-1.5 h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm focus-visible:outline-none focus-visible:ring-1 ring-ring"
                  value={form.preset}
                  onChange={(e) => pickPreset(e.target.value)}
                >
                  {LLM_PRESETS.map((p) => (
                    <option key={p.id} value={p.id} className="bg-card">
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label className={SECTION_LABEL} htmlFor="llm-model">
                  Model
                </Label>
                <Input
                  id="llm-model"
                  value={form.model}
                  onChange={(e) => setForm((f) => ({ ...f, model: e.target.value }))}
                  placeholder="gpt-4o-mini"
                  className="mt-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <Label className={SECTION_LABEL} htmlFor="llm-base-url">
                  Base URL
                </Label>
                <Input
                  id="llm-base-url"
                  value={form.base_url}
                  onChange={(e) => setForm((f) => ({ ...f, base_url: e.target.value }))}
                  placeholder="https://api.openai.com/v1"
                  className="mt-1.5"
                  spellCheck={false}
                />
                <p className="text-xs text-muted-foreground mt-1">
                  Any OpenAI-compatible endpoint. When hosted, it must be reachable from this app
                  (localhost only works in local dev).
                </p>
              </div>
              <div>
                <Label className={SECTION_LABEL} htmlFor="llm-key">
                  API key
                </Label>
                <Input
                  id="llm-key"
                  type="password"
                  autoComplete="off"
                  value={form.api_key}
                  onChange={(e) => setForm((f) => ({ ...f, api_key: e.target.value }))}
                  placeholder={form.api_key_set ? "••••••••  (saved — leave blank to keep)" : "sk-…"}
                  className="mt-1.5"
                />
              </div>
              <div>
                <Label className={SECTION_LABEL} htmlFor="llm-temp">
                  Temperature
                </Label>
                <Input
                  id="llm-temp"
                  type="number"
                  min={0}
                  max={2}
                  step={0.1}
                  value={form.temperature}
                  onChange={(e) => setForm((f) => ({ ...f, temperature: Number(e.target.value) }))}
                  className="mt-1.5"
                />
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              <Button onClick={save} disabled={busy !== null}>
                {busy === "save" ? "Saving…" : "Save model settings"}
              </Button>
              <Button variant="outline" onClick={runTest} disabled={busy !== null}>
                {busy === "test" ? "Testing…" : "Test connection"}
              </Button>
              {test && (
                <span
                  className={cn("text-sm", test.ok ? "text-emerald-600 dark:text-emerald-500" : "text-destructive")}
                  role="status"
                >
                  {test.ok ? `✓ ${test.text}` : `✕ ${test.text}`}
                </span>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type Automation = {
  id: number;
  name: string;
  enabled: boolean;
  priority: number;
  channel_ids: number[];
  category_ids: number[];
  stages: string[];
  platforms: string[];
  instructions: string;
};

const STAGE_LABELS: Record<string, string> = {
  filter: "Filter",
  categorize: "Categorize",
  translate: "Translate",
  rewrite: "Rewrite",
  generate: "Generate",
};

function AutomationsSection() {
  const [autos, setAutos] = useState<Automation[] | null>(null);
  const [channels, setChannels] = useState<{ id: number; title: string; username: string | null }[]>([]);
  const [categories, setCategories] = useState<{ id: number; name: string }[]>([]);
  const [editing, setEditing] = useState<Automation | "new" | null>(null);
  const [draft, setDraft] = useState<Automation | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const [a, ch, ca] = await Promise.all([
        api<Automation[]>("/automations"),
        api<any[]>("/channels").catch(() => []),
        api<any[]>("/categories").catch(() => []),
      ]);
      setAutos(a);
      setChannels(ch);
      setCategories(ca);
      setLoadError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        window.location.href = "/login";
        return;
      }
      setLoadError(ex?.message || "Couldn't load workflows.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  function startEdit(a: Automation | null) {
    setDraft(
      a
        ? { ...a }
        : {
            id: 0,
            name: "",
            enabled: true,
            priority: 0,
            channel_ids: [],
            category_ids: [],
            stages: ["filter", "categorize", "translate", "rewrite", "generate"],
            platforms: ["blog", "x"],
            instructions: "",
          }
    );
    setEditing(a ?? "new");
  }

  async function saveDraft() {
    if (!draft) return;
    setSaving(true);
    try {
      if (editing === "new") await api("/automations", { method: "POST", body: draft });
      else await api(`/automations/${draft.id}`, { method: "PATCH", body: draft });
      toast.success("Workflow saved");
      setEditing(null);
      setDraft(null);
      await load();
    } catch (ex: any) {
      toast.error(
        ex instanceof UnauthorizedError
          ? "Your session expired. Sign in again."
          : `Couldn't save: ${ex.message}`
      );
    } finally {
      setSaving(false);
    }
  }

  async function toggleEnabled(a: Automation, enabled: boolean) {
    setAutos((prev) => (prev ? prev.map((x) => (x.id === a.id ? { ...x, enabled } : x)) : prev));
    try {
      await api(`/automations/${a.id}`, { method: "PATCH", body: { ...a, enabled } });
    } catch (ex: any) {
      toast.error(`Couldn't update: ${ex?.message || "server error"}`);
      load();
    }
  }

  async function remove(a: Automation) {
    if (!window.confirm(`Delete workflow "${a.name}"?`)) return;
    try {
      await api(`/automations/${a.id}`, { method: "DELETE" });
      toast.success("Workflow deleted");
      await load();
    } catch (ex: any) {
      toast.error(`Couldn't delete: ${ex?.message || "server error"}`);
    }
  }

  const toggleInt = (arr: number[], id: number) =>
    arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id];
  const toggleStr = (arr: string[], k: string) =>
    arr.includes(k) ? arr.filter((x) => x !== k) : [...arr, k];
  const move = (arr: any[], i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= arr.length) return arr;
    const n = [...arr];
    [n[i], n[j]] = [n[j], n[i]];
    return n;
  };

  const scopeText = (ids: number[], all: { id: number; title?: string; name?: string }[], anyLabel: string) => {
    if (ids.length === 0) return anyLabel;
    const names = ids
      .map((id) => all.find((x) => x.id === id))
      .map((x) => (x as any)?.title || (x as any)?.name || "?");
    return names.join(", ");
  };

  if (loadError) {
    return (
      <Card>
        <CardContent className="p-5">
          <ErrorState what="routing workflows" error={loadError} onRetry={load} />
        </CardContent>
      </Card>
    );
  }

  if (!autos) {
    return (
      <Card>
        <CardContent className="p-5">
          <FormSkeleton fields={4} />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-base font-semibold">Routing workflows</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Send channels and categories through custom processing queues and content outputs —
              a lightweight n8n/Zapier for this pipeline.
            </p>
          </div>
          {!editing && (
            <Button onClick={() => startEdit(null)}>
              <Plus className="size-4 mr-1.5" aria-hidden />
              New workflow
            </Button>
          )}
        </div>

        {editing && draft ? (
          <div className="space-y-5 rounded-lg border p-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_130px]">
              <div>
                <Label className={SECTION_LABEL} htmlFor="auto-name">
                  Name
                </Label>
                <Input
                  id="auto-name"
                  className="mt-1.5"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="e.g. AI news → full pipeline"
                />
              </div>
              <div>
                <Label className={SECTION_LABEL} htmlFor="auto-prio">
                  Priority
                </Label>
                <Input
                  id="auto-prio"
                  className="mt-1.5"
                  type="number"
                  value={draft.priority}
                  onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) || 0 })}
                />
                <p className="text-xs text-muted-foreground mt-1">Higher wins on conflicts</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Switch
                id="auto-enabled"
                checked={draft.enabled}
                onCheckedChange={(v) => setDraft({ ...draft, enabled: v })}
              />
              <Label htmlFor="auto-enabled" className="text-sm font-medium">
                Enabled
              </Label>
            </div>

            {/* channels */}
            <div>
              <div className="flex items-center gap-2">
                <Switch
                  id="auto-any-ch"
                  checked={draft.channel_ids.length === 0}
                  onCheckedChange={(v) =>
                    setDraft({
                      ...draft,
                      channel_ids: v ? [] : channels.length ? [channels[0].id] : [],
                    })
                  }
                />
                <Label htmlFor="auto-any-ch" className="text-sm font-medium">
                  Any channel
                </Label>
                {draft.channel_ids.length > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {draft.channel_ids.length} selected
                  </span>
                )}
              </div>
              {draft.channel_ids.length > 0 && (
                <div className="mt-2 max-h-52 overflow-auto rounded-md border p-3 space-y-1.5">
                  {channels.length === 0 && (
                    <p className="text-sm text-muted-foreground">
                      No channels yet — connect on the Telegram page.
                    </p>
                  )}
                  {channels.map((ch) => (
                    <label key={ch.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-primary size-3.5"
                        checked={draft.channel_ids.includes(ch.id)}
                        onChange={() =>
                          setDraft({ ...draft, channel_ids: toggleInt(draft.channel_ids, ch.id) })
                        }
                      />
                      <span className="truncate">{ch.title}</span>
                      {ch.username && (
                        <span className="text-muted-foreground text-xs">@{ch.username}</span>
                      )}
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* categories */}
            <div>
              <div className="flex items-center gap-2">
                <Switch
                  id="auto-any-cat"
                  checked={draft.category_ids.length === 0}
                  onCheckedChange={(v) =>
                    setDraft({
                      ...draft,
                      category_ids: v ? [] : categories.length ? [categories[0].id] : [],
                    })
                  }
                />
                <Label htmlFor="auto-any-cat" className="text-sm font-medium">
                  Any category
                </Label>
                {draft.category_ids.length > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {draft.category_ids.length} selected
                  </span>
                )}
              </div>
              {draft.category_ids.length > 0 && (
                <div className="mt-2 max-h-44 overflow-auto rounded-md border p-3 space-y-1.5">
                  {categories.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        className="accent-primary size-3.5"
                        checked={draft.category_ids.includes(c.id)}
                        onChange={() =>
                          setDraft({
                            ...draft,
                            category_ids: toggleInt(draft.category_ids, c.id),
                          })
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* queue */}
            <div>
              <Label className={SECTION_LABEL}>Processing queue</Label>
              <p className="text-xs text-muted-foreground mt-1">
                Stages run top to bottom. Filter and categorize always read the original text.
              </p>
              <div className="mt-2 space-y-1.5">
                {draft.stages.length === 0 && (
                  <p className="text-sm text-muted-foreground">
                    No stages selected — posts will only be recorded.
                  </p>
                )}
                {draft.stages.map((k, i) => (
                  <div
                    key={k}
                    className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm"
                  >
                    <span className="text-muted-foreground w-4 text-right" aria-hidden>
                      {i + 1}
                    </span>
                    <span className="flex-1 font-medium">{STAGE_LABELS[k] || k}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      aria-label={`Move ${STAGE_LABELS[k]} up`}
                      disabled={i === 0}
                      onClick={() => setDraft({ ...draft, stages: move(draft.stages, i, -1) })}
                    >
                      <ArrowUp className="size-3.5" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      aria-label={`Move ${STAGE_LABELS[k]} down`}
                      disabled={i === draft.stages.length - 1}
                      onClick={() => setDraft({ ...draft, stages: move(draft.stages, i, 1) })}
                    >
                      <ArrowDown className="size-3.5" aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-destructive"
                      aria-label={`Remove ${STAGE_LABELS[k]} from queue`}
                      onClick={() =>
                        setDraft({ ...draft, stages: draft.stages.filter((x) => x !== k) })
                      }
                    >
                      <X className="size-3.5" aria-hidden />
                    </Button>
                  </div>
                ))}
              </div>
              {STAGE_KEYS.filter((k) => !draft.stages.includes(k)).length > 0 && (
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-muted-foreground">Add stage:</span>
                  {STAGE_KEYS.filter((k) => !draft.stages.includes(k)).map((k) => (
                    <Button
                      key={k}
                      variant="outline"
                      size="sm"
                      className="h-7"
                      onClick={() => setDraft({ ...draft, stages: [...draft.stages, k] })}
                    >
                      + {STAGE_LABELS[k]}
                    </Button>
                  ))}
                </div>
              )}
            </div>

            {/* platforms */}
            <div>
              <Label className={SECTION_LABEL}>Content to generate</Label>
              <div className="mt-2 flex gap-2 flex-wrap">
                {PLATS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setDraft({ ...draft, platforms: toggleStr(draft.platforms, p) })}
                    className={cn(
                      "rounded-full border px-3 py-1 text-sm transition",
                      draft.platforms.includes(p)
                        ? "bg-primary text-primary-foreground border-primary"
                        : "text-muted-foreground border-input hover:bg-accent"
                    )}
                    aria-pressed={draft.platforms.includes(p)}
                  >
                    {PLAT_LABEL[p]}
                  </button>
                ))}
              </div>
              {draft.platforms.length === 0 && (
                <p className="text-xs text-muted-foreground mt-1">
                  None selected — inherits the pipeline&apos;s default outputs.
                </p>
              )}
            </div>

            {/* instructions */}
            <div>
              <Label className={SECTION_LABEL} htmlFor="auto-instructions">
                How to process (optional)
              </Label>
              <Textarea
                id="auto-instructions"
                className="mt-1.5"
                rows={3}
                value={draft.instructions}
                onChange={(e) => setDraft({ ...draft, instructions: e.target.value })}
                placeholder="Guidance appended to rewrite & generate prompts — tone, audience, formatting rules…"
              />
            </div>

            <div className="flex items-center gap-3">
              <Button onClick={saveDraft} disabled={saving || !draft.name.trim()}>
                {saving ? "Saving…" : "Save workflow"}
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setEditing(null);
                  setDraft(null);
                }}
                disabled={saving}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : autos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No routing workflows yet — create one to send specific channels or categories through
            a custom queue.
          </p>
        ) : (
          <div className="space-y-3">
            {autos.map((a) => (
              <div key={a.id} className="rounded-lg border p-4 space-y-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="font-medium text-sm">{a.name}</span>
                  {a.priority > 0 && (
                    <Badge variant="outline" className="text-xs">
                      priority {a.priority}
                    </Badge>
                  )}
                  {!a.enabled && (
                    <Badge variant="warning" className="text-xs">
                      paused
                    </Badge>
                  )}
                  <div className="ml-auto flex items-center gap-1">
                    <Switch
                      checked={a.enabled}
                      onCheckedChange={(v) => toggleEnabled(a, v)}
                      aria-label={`Enable ${a.name}`}
                    />
                    <Button variant="ghost" size="sm" onClick={() => startEdit(a)}>
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      onClick={() => remove(a)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground">
                  <span className="text-foreground">Scope:</span>{" "}
                  {scopeText(a.channel_ids, channels, "Any channel")} ·{" "}
                  {scopeText(a.category_ids, categories, "Any category")}
                </p>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs text-muted-foreground">Queue:</span>
                  {a.stages.length === 0 && (
                    <span className="text-xs text-muted-foreground">none</span>
                  )}
                  {a.stages.map((k, i) => (
                    <span key={k} className="flex items-center gap-1">
                      {i > 0 && (
                        <span className="text-muted-foreground text-xs" aria-hidden>
                          →
                        </span>
                      )}
                      <Badge variant="outline" className="text-xs font-normal">
                        {STAGE_LABELS[k] || k}
                      </Badge>
                    </span>
                  ))}
                </div>
                {a.platforms.length > 0 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs text-muted-foreground">Generates:</span>
                    {a.platforms.map((p) => (
                      <Badge key={p} variant="secondary" className="text-xs font-normal">
                        {PLAT_LABEL[p] || p}
                      </Badge>
                    ))}
                  </div>
                )}
                {a.instructions && (
                  <p className="text-xs text-muted-foreground line-clamp-2">{a.instructions}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
