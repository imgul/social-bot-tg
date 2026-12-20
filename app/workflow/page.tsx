"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/client";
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

export default function WorkflowPage() {
  const [wf, setWf] = useState<Workflow | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    api<Workflow>("/workflow").then(setWf).catch((e) => toast.error(e.message));
  }, []);

  if (!wf) return <div className="text-muted-foreground">Loading…</div>;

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
      toast.success("Workflow saved ✓");
    } catch (ex: any) {
      toast.error(ex.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Workflow</h1>
        <Button onClick={save} disabled={!dirty}>💾 Save workflow</Button>
      </div>

      <Card>
        <CardContent className="p-5 space-y-4">
          <h3 className="text-sm font-bold text-primary uppercase tracking-wider">Global settings</h3>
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
              <span>Target language for output</span>
              <select
                className="h-9 rounded-md border border-input bg-transparent px-3 text-sm"
                value={wf.settings.target_language || "en"}
                onChange={(e) => patch((w) => (w.settings.target_language = e.target.value))}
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
            <button
              className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-secondary/40 transition-colors"
              onClick={() => setExpanded(expanded === s.id ? null : s.id)}
            >
              <span className="w-7 h-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-xs font-extrabold shrink-0">
                {i + 1}
              </span>
              <span className="flex-1 font-semibold">
                {s.name} <span className="text-muted-foreground font-mono text-xs ml-1">{s.key}</span>
              </span>
              <span
                onClick={(e) => {
                  e.stopPropagation();
                  patch((w) => {
                    const st = w.stages.find((x) => x.id === s.id);
                    if (st) st.enabled = !st.enabled;
                  });
                }}
              >
                <Switch checked={s.enabled} />
              </span>
            </button>

            {expanded === s.id && (
              <CardContent className="border-t space-y-4">
                {s.prompt ? (
                  <div>
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                      Prompt template
                    </Label>
                    <Textarea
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
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Platforms</Label>
                    <div className="flex gap-2 flex-wrap mt-1.5">
                      {PLATS.map((p) => {
                        const on = (s.config.platforms || PLATS).includes(p);
                        return (
                          <button
                            key={p}
                            className={cn(
                              "px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors",
                              on
                                ? "bg-primary/20 text-primary border-primary"
                                : "bg-secondary text-muted-foreground border-transparent"
                            )}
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
                            {p}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {s.key === "translate" && (
                  <div>
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                      Stage target language
                    </Label>
                    <Input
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
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">
                      Min score to keep (0–1)
                    </Label>
                    <Input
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
                    <Label className="text-xs uppercase tracking-wider text-muted-foreground">Mode</Label>
                    <select
                      className="mt-1.5 h-9 rounded-md border border-input bg-transparent px-3 text-sm"
                      value={s.config.mode || "manual"}
                      onChange={(e) =>
                        patch((w) => {
                          const st = w.stages.find((x) => x.id === s.id);
                          if (st) st.config.mode = e.target.value;
                        })
                      }
                    >
                      <option value="manual" className="bg-card">manual — approve first</option>
                      <option value="auto" className="bg-card">auto — publish immediately</option>
                    </select>
                  </div>
                )}
              </CardContent>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}
