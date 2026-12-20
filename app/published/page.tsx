"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Radio, Tag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { ErrorState, ListSkeleton } from "@/components/async-state";
import { api, timeAgo, UnauthorizedError } from "@/lib/client";

type Item = { id: number; title: string; channel: string; category: string | null; status: string; created_at: string };

export default function PublishedPage() {
  const router = useRouter();
  const [items, setItems] = useState<Item[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function load() {
    try {
      const d = await api<{ items: Item[] }>("/posts?status=published&limit=60");
      setItems(d.items);
      setLoadError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        router.replace("/login");
        return;
      }
      setLoadError(ex?.message || "The server returned an error.");
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold">Published</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Everything the pipeline has sent to your connected accounts.
        </p>
      </div>

      <div className="space-y-2 max-w-[700px]">
        {loadError && items === null && (
          <ErrorState what="published posts" error={loadError} onRetry={load} />
        )}
        {items === null && !loadError && <ListSkeleton rows={5} />}
        {items !== null && items.length === 0 && (
          <Card className="p-8 text-center">
            <p className="text-sm font-medium">Nothing published yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Approve a post in the inbox, then use Publish to send it to your connected accounts.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => router.push("/inbox")}>
              Open inbox
            </Button>
          </Card>
        )}
        {(items || []).map((p) => (
          <button
            key={p.id}
            onClick={() => router.push(`/inbox?post=${p.id}`)}
            className="row-hover w-full text-left rounded-xl border bg-card px-3.5 py-3 transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring hover:border-primary/60"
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
    </div>
  );
}
