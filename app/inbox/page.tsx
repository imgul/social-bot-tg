"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { StatusBadge } from "@/components/status-badge";
import { api, copyText, timeAgo } from "@/lib/client";
import { cn } from "@/lib/utils";

type ListItem = {
  id: number;
  title: string;
  channel: string;
  category: string | null;
  status: string;
  created_at: string;
};

type Detail = {
  id: number;
  channel: { id: number; title: string; username: string | null } | null;
  telegram_url: string | null;
  raw_text: string;
  status: string;
  source_language: string | null;
  target_language: string | null;
  filter_verdict: { keep?: boolean; reason?: string; score?: number; engine?: string } | null;
  category: string | null;
  category_confidence: number | null;
  tags: string[];
  translated_text: string | null;
  rewritten_text: string | null;
  title: string | null;
  summary: string | null;
  generated: Record<string, any> | null;
  error: string | null;
  created_at: string;
  deliveries: { id: number; platform: string; status: string; external_id: string | null; error: string | null; sent_at: string | null }[];
};

const PLATS = ["blog", "x", "linkedin", "whatsapp", "instagram", "facebook"] as const;
const PLAT_LABEL: Record<string, string> = {
  blog: "📝 Blog", x: "𝕏 X / Twitter", linkedin: "💼 LinkedIn",
  whatsapp: "💬 WhatsApp", instagram: "📸 Instagram", facebook: "👤 Facebook",
};

export default function InboxPage() {
  return (
    <Suspense fallback={<div className="text-muted-foreground">Loading…</div>}>
      <Inbox />
    </Suspense>
  );
}

function Inbox() {
  const searchParams = useSearchParams();
  const initialPost = searchParams.get("post");

  const [items, setItems] = useState<ListItem[]>([]);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(initialPost ? Number(initialPost) : null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (query) params.set("q", query);
      params.set("limit", "60");
      const data = await api<{ items: ListItem[] }>(`/posts?${params}`);
      setItems(data.items);
    } catch {
      /* ignore */
    }
  }, [status, query]);

  const loadDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    try {
      setDetail(await api<Detail>(`/posts/${id}`));
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    loadList();
    const t = setInterval(loadList, 8000);
    return () => clearInterval(t);
  }, [loadList]);

  useEffect(() => {
    if (selected != null) loadDetail(selected);
  }, [selected, loadDetail]);

  async function action(act: "approve" | "reject" | "reprocess" | "publish") {
    if (selected == null) return;
    try {
      if (act === "publish") {
        const r = await api<{ results: { platform: string; status: string; dry_run?: boolean }[] }>(
          `/posts/${selected}/publish`, { method: "POST" }
        );
        const sent = r.results.filter((x) => x.status === "sent").length;
        const dry = r.results.filter((x) => x.dry_run).length;
        toast.success(`Published to ${sent} platform${sent !== 1 ? "s" : ""}${dry ? ` (${dry} dry-run)` : ""}`);
      } else if (act === "reprocess") {
        await api(`/posts/${selected}/reprocess`, { method: "POST" });
        toast.success("Re-processed ✓");
      } else {
        await api(`/posts/${selected}/${act}`, { method: "POST" });
        toast.success(act === "approve" ? "Approved ✓" : "Rejected");
      }
      await Promise.all([loadDetail(selected), loadList()]);
    } catch (ex: any) {
      toast.error(ex.message);
    }
  }

  function copy(key: string) {
    if (!detail) return;
    const gen = detail.generated || {};
    const text =
      key === "raw" ? detail.raw_text :
      key === "translated" ? detail.translated_text || "" :
      key === "rewritten" ? detail.rewritten_text || "" :
      key === "blog" ? (typeof gen.blog === "object" ? gen.blog.content_md || JSON.stringify(gen.blog, null, 2) : gen.blog || "") :
      Array.isArray(gen[key]) ? gen[key].join("\n\n—\n\n") :
      gen[key] || "";
    copyText(String(text)).then(() => toast.success("Copied ✓"));
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <h1 className="text-2xl font-bold">Inbox</h1>
        <div className="flex gap-2.5">
          <Input
            placeholder="Search posts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-56"
          />
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="ready">Ready (needs review)</SelectItem>
              <SelectItem value="approved">Approved</SelectItem>
              <SelectItem value="filtered">Filtered out</SelectItem>
              <SelectItem value="processing">Processing</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid lg:grid-cols-[340px_1fr] gap-4 items-start">
        <div className="space-y-2 max-h-[75vh] overflow-y-auto pr-1">
          {items.length === 0 && (
            <Card className="p-8 text-center text-muted-foreground text-sm">No posts match.</Card>
          )}
          {items.map((p) => (
            <button
              key={p.id}
              onClick={() => setSelected(p.id)}
              className={cn(
                "w-full text-left rounded-xl border bg-card px-3.5 py-3 transition-colors",
                selected === p.id ? "border-primary bg-secondary/60" : "hover:border-primary/60"
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-sm font-semibold truncate">{p.title}</span>
                <StatusBadge status={p.status} />
              </div>
              <div className="flex gap-2 text-xs text-muted-foreground">
                <span className="truncate">📡 {p.channel}</span>
                {p.category && <span className="truncate">🏷 {p.category}</span>}
                <span className="ml-auto shrink-0">{timeAgo(p.created_at)}</span>
              </div>
            </button>
          ))}
        </div>

        <div className="max-h-[75vh] overflow-y-auto rounded-xl border bg-card p-5">
          {!detail && (
            <div className="text-center text-muted-foreground py-24">Select a post to review →</div>
          )}
          {detail && detailLoading && !detail.id ? (
            <div className="text-center text-muted-foreground py-24">Loading…</div>
          ) : detail && <DetailPane detail={detail} onAction={action} onCopy={copy} />}
        </div>
      </div>
    </div>
  );
}

function Section({ title, onCopy, children, mono }: { title: string; onCopy?: () => void; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="mb-4">
      <div className="flex justify-between items-center mb-1.5">
        <span className="text-[11px] font-extrabold uppercase tracking-wider text-primary">{title}</span>
        {onCopy && (
          <button onClick={onCopy} className="text-xs text-muted-foreground hover:text-primary">
            copy
          </button>
        )}
      </div>
      <div
        className={cn(
          "bg-secondary/60 border rounded-lg px-3.5 py-3 text-sm whitespace-pre-wrap break-words max-h-64 overflow-y-auto",
          mono && "font-mono text-xs"
        )}
      >
        {children}
      </div>
    </div>
  );
}

function DetailPane({
  detail: p,
  onAction,
  onCopy,
}: {
  detail: Detail;
  onAction: (a: "approve" | "reject" | "reprocess" | "publish") => void;
  onCopy: (key: string) => void;
}) {
  const gen = p.generated || {};
  const hasGen = !!p.generated && !!p.generated.engine;
  const verdict = p.filter_verdict;
  const blog = gen.blog;
  const blogText =
    blog && typeof blog === "object" ? blog.content_md || JSON.stringify(blog, null, 2) : blog;

  return (
    <div>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <h2 className="text-lg font-bold">{p.title || "Untitled"}</h2>
        <StatusBadge status={p.status} />
      </div>
      <div className="flex gap-3 text-xs text-muted-foreground mt-1.5 mb-4 flex-wrap">
        <span>
          📡 {p.channel?.title || "?"}
          {p.channel?.username ? ` (@${p.channel.username})` : ""}
        </span>
        <span>
          🌐 {p.source_language || "?"} → {p.target_language || "en"}
        </span>
        {p.telegram_url && (
          <a href={p.telegram_url} target="_blank" rel="noopener" className="text-primary hover:underline">
            view on Telegram ↗
          </a>
        )}
        <span>{timeAgo(p.created_at)}</span>
      </div>

      {p.error && (
        <div className="border-l-2 border-destructive bg-destructive/10 px-3.5 py-2.5 rounded-r-lg text-sm mb-3.5">
          ⚠️ {p.error}
        </div>
      )}
      {verdict && (
        <div
          className={cn(
            "border-l-2 bg-secondary/60 px-3.5 py-2.5 rounded-r-lg text-sm mb-4",
            verdict.keep === false ? "border-destructive" : "border-emerald-500"
          )}
        >
          {verdict.keep === false ? "🚫 Filtered out" : "✅ Passed filter"} — {verdict.reason}{" "}
          {verdict.score != null && `(score ${verdict.score})`}{" "}
          <span className="text-muted-foreground">· {verdict.engine}</span>
        </div>
      )}

      <div className="flex gap-2 flex-wrap mb-5">
        {p.status === "ready" && (
          <Button size="sm" onClick={() => onAction("approve")}>✅ Approve</Button>
        )}
        {p.status === "approved" && (
          <Button size="sm" onClick={() => onAction("publish")}>🚀 Publish</Button>
        )}
        {p.status !== "filtered" && p.status !== "published" && (
          <Button size="sm" variant="outline" onClick={() => onAction("reject")}>🗑 Reject</Button>
        )}
        <Button size="sm" variant="outline" onClick={() => onAction("reprocess")}>🔁 Re-run pipeline</Button>
      </div>

      <div className="mb-4">
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-primary mb-1.5">
          Category & tags
        </div>
        <div>
          {p.category ? (
            <Badge variant="outline" className="bg-primary/15 text-primary border-transparent mr-1">
              {p.category}
              {p.category_confidence != null && ` · ${Math.round(p.category_confidence * 100)}%`}
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">uncategorized</span>
          )}
          {(p.tags || []).map((t) => (
            <Badge key={t} variant="secondary" className="mr-1 mt-1">
              #{t}
            </Badge>
          ))}
        </div>
      </div>

      <Section title="Original post" onCopy={() => onCopy("raw")}>{p.raw_text}</Section>
      {p.translated_text && p.translated_text !== p.raw_text && (
        <Section title={`Translated (${p.target_language || "en"})`} onCopy={() => onCopy("translated")}>
          {p.translated_text}
        </Section>
      )}
      {p.rewritten_text && p.rewritten_text !== p.translated_text && (
        <Section title="Rewritten / edited" onCopy={() => onCopy("rewritten")}>
          {p.rewritten_text}
        </Section>
      )}

      {hasGen ? (
        <>
          {blogText && (
            <Section title="📝 Blog post" onCopy={() => onCopy("blog")} mono>
              {blogText}
            </Section>
          )}
          <div className="mb-4">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-primary mb-1.5">
              Social posts
            </div>
            <div className="grid md:grid-cols-2 gap-2.5">
              {PLATS.filter((pl) => pl !== "blog" && gen[pl]).map((pl) => (
                <div key={pl} className="bg-secondary/60 border rounded-lg p-3.5">
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="text-[11px] font-extrabold uppercase tracking-wider text-primary">
                      {PLAT_LABEL[pl]}
                    </span>
                    <button onClick={() => onCopy(pl)} className="text-xs text-muted-foreground hover:text-primary">
                      copy
                    </button>
                  </div>
                  <div className="text-sm whitespace-pre-wrap max-h-44 overflow-y-auto">
                    {Array.isArray(gen[pl]) ? gen[pl].join("\n\n—\n\n") : gen[pl]}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground mb-4">No generated content yet.</p>
      )}

      {p.deliveries?.length > 0 && (
        <>
          <Separator className="my-4" />
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-primary mb-2">
            Delivery log
          </div>
          <div className="space-y-2">
            {p.deliveries.map((d) => (
              <div key={d.id} className="bg-secondary/60 border rounded-lg px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-semibold">{d.platform}</span>
                  <StatusBadge status={d.status} />
                  {d.error && <span className="text-destructive text-xs truncate">{d.error.slice(0, 120)}</span>}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {d.external_id ? `id: ${d.external_id}` : ""} {d.sent_at ? `· ${timeAgo(d.sent_at)}` : ""}
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
