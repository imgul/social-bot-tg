"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/status-badge";
import { ErrorState, StatsSkeleton } from "@/components/async-state";
import { api, timeAgo, UnauthorizedError } from "@/lib/client";

type Stats = {
  total_posts: number;
  ready: number;
  approved: number;
  published: number;
  filtered: number;
  failed: number;
  channels: number;
  top_categories: { name: string; count: number }[];
  recent: { id: number; title: string; channel: string; status: string; created_at: string }[];
  llm_available: boolean;
  telegram_connected: boolean;
};

export default function DashboardPage() {
  const router = useRouter();
  const [stats, setStats] = useState<Stats | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [simChannel, setSimChannel] = useState("Code Stars");
  const [simUser, setSimUser] = useState("code_stars");
  const [simText, setSimText] = useState(
    "🚀 trending repo: fastapi-boilerplate\nA production-ready FastAPI template with auth, tests and Docker. 2.4k stars this week.\nhttps://github.com/example/fastapi-boilerplate"
  );
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      setStats(await api<Stats>("/stats"));
      setLoadError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        router.replace("/login");
        return;
      }
      // Keep showing stale data on background refresh failures; only surface
      // the error when we have nothing to show.
      setLoadError(ex?.message || "The server returned an error.");
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);

  async function simulate() {
    setBusy(true);
    try {
      const r = await api<{ id: number }>("/simulate", {
        method: "POST",
        body: { channel: simChannel, username: simUser, text: simText, description: "" },
      });
      toast.success(`Post #${r.id} processed — open it in the inbox to review`);
      setTimeout(() => router.push(`/inbox?post=${r.id}`), 600);
    } catch (ex: any) {
      toast.error(ex instanceof UnauthorizedError ? "Your session expired. Sign in again." : `Couldn't run the simulation: ${ex.message}`);
    } finally {
      setBusy(false);
    }
  }

  if (!stats) {
    return (
      <div className="space-y-6">
        <PageHeader />
        {loadError ? (
          <ErrorState what="dashboard stats" error={loadError} onRetry={load} />
        ) : (
          <StatsSkeleton />
        )}
      </div>
    );
  }

  const maxCat = Math.max(1, ...stats.top_categories.map((c) => c.count));

  return (
    <div className="space-y-6">
      <PageHeader />

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3.5">
        <StatCard label="Total posts" value={stats.total_posts} />
        <StatCard
          label="Needs review"
          value={stats.ready}
          tone="text-amber-700 dark:text-amber-400"
        />
        <StatCard label="Approved" value={stats.approved} tone="text-primary" />
        <StatCard
          label="Published"
          value={stats.published}
          tone="text-emerald-700 dark:text-emerald-400"
        />
        <StatCard label="Filtered out" value={stats.filtered} tone="text-destructive" />
        <StatCard
          label="Channels"
          value={stats.channels}
          tone="text-violet-700 dark:text-violet-400"
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Top categories</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {stats.top_categories.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No categorized posts yet. Run a post through the pipeline below.
              </p>
            )}
            {stats.top_categories.map((c) => (
              <div key={c.name} className="flex items-center gap-2.5 text-sm">
                <span className="w-40 truncate text-muted-foreground">{c.name}</span>
                <span className="flex-1 h-2 bg-secondary rounded-full overflow-hidden">
                  <span
                    className="block h-full bg-primary rounded-full"
                    style={{ width: `${(c.count / maxCat) * 100}%` }}
                  />
                </span>
                <span className="w-7 text-right font-semibold tnum">{c.count}</span>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold">Recent activity</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {stats.recent.length === 0 && (
              <p className="text-sm text-muted-foreground">
                Nothing here yet — simulate a post below to see the pipeline work.
              </p>
            )}
            {stats.recent.map((p) => (
              <button
                key={p.id}
                onClick={() => router.push(`/inbox?post=${p.id}`)}
                className="row-hover w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border border-transparent bg-secondary/50 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring"
              >
                <span className="flex-1 truncate">{p.title}</span>
                <StatusBadge status={p.status} />
              </button>
            ))}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Simulate an incoming channel post</CardTitle>
          <p className="text-sm text-muted-foreground">
            Posts you send here run through the exact same pipeline as live Telegram ingestion.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2.5">
            <Input name="sim_channel" value={simChannel} onChange={(e) => setSimChannel(e.target.value)} placeholder="Channel name" aria-label="Channel name" />
            <Input name="sim_username" value={simUser} onChange={(e) => setSimUser(e.target.value)} placeholder="Username" aria-label="Channel username" />
          </div>
          <Textarea name="sim_text" rows={4} value={simText} onChange={(e) => setSimText(e.target.value)} aria-label="Post text" />
          <Button onClick={simulate} disabled={busy}>
            {busy ? "Running…" : "Run through pipeline"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

function PageHeader() {
  return (
    <div>
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Everything flowing through the pipeline, live.
      </p>
    </div>
  );
}

function StatCard({ label, value, tone = "text-foreground" }: { label: string; value: number; tone?: string }) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className={`text-3xl font-semibold tnum leading-none ${tone}`}>{value}</div>
        <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground mt-1.5">{label}</div>
      </CardContent>
    </Card>
  );
}
