"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/status-badge";
import { api, timeAgo } from "@/lib/client";

type Item = { id: number; title: string; channel: string; category: string | null; status: string; created_at: string };

export default function PublishedPage() {
  const router = useRouter();
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    api<{ items: Item[] }>("/posts?status=published&limit=60")
      .then((d) => setItems(d.items))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold">Published</h1>
      <div className="space-y-2 max-w-[700px]">
        {items.length === 0 && (
          <Card className="p-8 text-center text-muted-foreground text-sm">
            Nothing published yet — approve a post and hit Publish.
          </Card>
        )}
        {items.map((p) => (
          <button
            key={p.id}
            onClick={() => router.push(`/inbox?post=${p.id}`)}
            className="w-full text-left rounded-xl border bg-card px-3.5 py-3 hover:border-primary/60 transition-colors"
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
    </div>
  );
}
