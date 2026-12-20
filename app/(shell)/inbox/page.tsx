"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, Radio, Tag } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { StatusBadge } from "@/components/status-badge";
import { DetailSkeleton, ErrorState, ListSkeleton } from "@/components/async-state";
import { api, copyText, timeAgo, UnauthorizedError } from "@/lib/client";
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
  blog: "Blog", x: "X / Twitter", linkedin: "LinkedIn",
  whatsapp: "WhatsApp", instagram: "Instagram", facebook: "Facebook",
};

const SECTION_LABEL = "text-[11px] font-medium uppercase tracking-wider text-muted-foreground";

export default function InboxPage() {
  return (
    <Suspense
      fallback={
        <div className="grid lg:grid-cols-[340px_1fr] gap-4">
          <ListSkeleton rows={7} />
          <div className="rounded-xl border bg-card">
            <DetailSkeleton />
          </div>
        </div>
      }
    >
      <Inbox />
    </Suspense>
  );
}

function Inbox() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPost = searchParams.get("post");

  const [items, setItems] = useState<ListItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selected, setSelected] = useState<number | null>(initialPost ? Number(initialPost) : null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);

  // Search as you type, but don't hit the API on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  const loadList = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (status && status !== "all") params.set("status", status);
      if (debouncedQuery) params.set("q", debouncedQuery);
      params.set("limit", "60");
      const data = await api<{ items: ListItem[] }>(`/posts?${params}`);
      setItems(data.items);
      setListError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        router.replace("/login");
        return;
      }
      // Only replace the list with an error when we have nothing to show;
      // background refresh failures keep the current view.
      setListError(ex?.message || "The server returned an error.");
    }
  }, [status, debouncedQuery, router]);

  const loadDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      setDetail(await api<Detail>(`/posts/${id}`));
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        router.replace("/login");
        return;
      }
      setDetailError(ex?.message || "The server returned an error.");
    } finally {
      setDetailLoading(false);
    }
  }, [router]);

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
        toast.success(
          sent > 0
            ? `Published to ${sent} platform${sent !== 1 ? "s" : ""}${dry ? ` (${dry} dry-run)` : ""}`
            : "Nothing published — connect a social account first"
        );
      } else if (act === "reprocess") {
        await api(`/posts/${selected}/reprocess`, { method: "POST" });
        toast.success("Post re-processed");
      } else {
        await api(`/posts/${selected}/${act}`, { method: "POST" });
        toast.success(act === "approve" ? "Post approved" : "Post rejected");
      }
      await Promise.all([loadDetail(selected), loadList()]);
    } catch (ex: any) {
      toast.error(
        ex instanceof UnauthorizedError
          ? "Your session expired. Sign in again."
          : `Couldn't ${act === "reprocess" ? "re-run" : act}: ${ex.message}`
      );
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
    copyText(String(text)).then(() => toast.success("Copied to clipboard"));
  }

  const filtered = !!(status || debouncedQuery);
  const showListError = listError && items === null;
  const showEmptyList = items !== null && items.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Inbox</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Review what the pipeline produced, then approve, publish, or reject.
          </p>
        </div>
        <div className="flex gap-2.5">
          <Input
            id="inbox-q"
            name="q"
            placeholder="Search posts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-56"
            aria-label="Search posts"
          />
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger className="w-48" aria-label="Filter by status">
              <SelectValue placeholder="All statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="new">New (not processed)</SelectItem>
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
          {showListError && (
            <ErrorState what="posts" error={listError} onRetry={loadList} />
          )}
          {items === null && !showListError && <ListSkeleton rows={7} />}
          {showEmptyList && (
            <Card className="p-8 text-center">
              <p className="text-sm font-medium">
                {filtered ? "No posts match these filters" : "No posts yet"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {filtered
                  ? "Try a different search or status — or clear the filters to see everything."
                  : "Connect Telegram on the Telegram page to import or receive posts."}
              </p>
              {filtered && (
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setQuery("");
                    setStatus("");
                  }}
                >
                  Clear filters
                </Button>
              )}
            </Card>
          )}
          {(items || []).map((p) => (
            <button
              key={p.id}
              onClick={() => setSelected(p.id)}
              className={cn(
                "row-hover w-full text-left rounded-xl border bg-card px-3.5 py-3 transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring",
                selected === p.id ? "border-primary bg-secondary/60" : "hover:border-primary/60"
              )}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-sm font-medium truncate">{p.title}</span>
                <StatusBadge status={p.status} />
              </div>
              <div className="flex gap-2 text-xs text-muted-foreground">
                <span className="flex items-center gap-1 truncate">
                  <Radio className="size-3 shrink-0" aria-hidden />
                  {p.channel}
                </span>
                {p.category && (
                  <span className="flex items-center gap-1 truncate">
                    <Tag className="size-3 shrink-0" aria-hidden />
                    {p.category}
                  </span>
                )}
                <span className="ml-auto shrink-0">{timeAgo(p.created_at)}</span>
              </div>
            </button>
          ))}
        </div>

        <div
          className={cn(
            "max-h-[75vh] overflow-y-auto rounded-xl border bg-card p-5 transition-opacity",
            detailLoading && detail ? "opacity-60" : ""
          )}
        >
          {!detail && detailLoading && <DetailSkeleton />}
          {!detail && !detailLoading && detailError && (
            <ErrorState what="this post" error={detailError} onRetry={() => selected != null && loadDetail(selected)} className="border-0" />
          )}
          {!detail && !detailLoading && !detailError && (
            <div className="text-center py-24">
              <p className="text-sm font-medium">Select a post to review</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Pick anything from the queue on the left — search and status filters are above it.
              </p>
            </div>
          )}
          {detail && detailError && (
            <ErrorState what="this post" error={detailError} onRetry={() => loadDetail(detail.id)} className="mb-4" />
          )}
          {detail && <DetailPane detail={detail} onAction={action} onCopy={copy} />}
        </div>
      </div>
    </div>
  );
}

function Section({ title, onCopy, children, mono }: { title: string; onCopy?: () => void; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="mb-4">
      <div className="flex justify-between items-center mb-1.5">
        <span className={SECTION_LABEL}>{title}</span>
        {onCopy && (
          <button
            onClick={onCopy}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring rounded"
          >
            Copy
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
        <span className="flex items-center gap-1">
          <Radio className="size-3" aria-hidden />
          {p.channel?.title || "?"}
          {p.channel?.username ? ` (@${p.channel.username})` : ""}
        </span>
        <span>{p.source_language || "?"} → {p.target_language || "en"}</span>
        {p.telegram_url && (
          <a href={p.telegram_url} target="_blank" rel="noopener" className="text-primary hover:underline">
            View on Telegram
          </a>
        )}
        <span>{timeAgo(p.created_at)}</span>
      </div>

      {p.error && (
        <div
          role="alert"
          className="flex items-start gap-2 border-l-2 border-destructive bg-destructive/10 px-3.5 py-2.5 rounded-r-lg text-sm mb-3.5"
        >
          <AlertTriangle className="size-4 shrink-0 mt-0.5 text-destructive" aria-hidden />
          <span>{p.error}</span>
        </div>
      )}
      {verdict && (
        <div
          className={cn(
            "border-l-2 bg-secondary/60 px-3.5 py-2.5 rounded-r-lg text-sm mb-4",
            verdict.keep === false ? "border-destructive" : "border-emerald-500"
          )}
        >
          {verdict.keep === false ? "Filtered out" : "Passed filter"} — {verdict.reason}{" "}
          {verdict.score != null && `(score ${verdict.score})`}{" "}
          <span className="text-muted-foreground">· {verdict.engine}</span>
        </div>
      )}

      <div className="flex gap-2 flex-wrap mb-5">
        {p.status === "ready" && (
          <Button size="sm" onClick={() => onAction("approve")}>Approve</Button>
        )}
        {p.status === "approved" && (
          <Button size="sm" onClick={() => onAction("publish")}>Publish</Button>
        )}
        {p.status !== "filtered" && p.status !== "published" && (
          <Button size="sm" variant="outline" onClick={() => onAction("reject")}>Reject</Button>
        )}
        <Button size="sm" variant="outline" onClick={() => onAction("reprocess")}>Re-run pipeline</Button>
      </div>

      <div className="mb-4">
        <div className={cn(SECTION_LABEL, "mb-1.5")}>Category &amp; tags</div>
        <div>
          {p.category ? (
            <Badge variant="outline" className="bg-primary/15 text-primary border-transparent mr-1">
              {p.category}
              {p.category_confidence != null && ` · ${Math.round(p.category_confidence * 100)}%`}
            </Badge>
          ) : (
            <span className="text-xs text-muted-foreground">Uncategorized</span>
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
            <Section title="Blog post" onCopy={() => onCopy("blog")} mono>
              {blogText}
            </Section>
          )}
          <div className="mb-4">
            <div className={cn(SECTION_LABEL, "mb-1.5")}>Social posts</div>
            <div className="grid md:grid-cols-2 gap-2.5">
              {PLATS.filter((pl) => pl !== "blog" && gen[pl]).map((pl) => (
                <div key={pl} className="bg-secondary/60 border rounded-lg p-3.5">
                  <div className="flex justify-between items-center mb-1.5">
                    <span className={SECTION_LABEL}>{PLAT_LABEL[pl]}</span>
                    <button
                      onClick={() => onCopy(pl)}
                      className="text-xs text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring rounded"
                    >
                      Copy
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
        <p className="text-sm text-muted-foreground mb-4">
          No generated content yet — run the pipeline again if this looks stuck.
        </p>
      )}

      {p.deliveries?.length > 0 && (
        <>
          <Separator className="my-4" />
          <div className={cn(SECTION_LABEL, "mb-2")}>Delivery log</div>
          <div className="space-y-2">
            {p.deliveries.map((d) => (
              <div key={d.id} className="bg-secondary/60 border rounded-lg px-3.5 py-2.5">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium">{d.platform}</span>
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
