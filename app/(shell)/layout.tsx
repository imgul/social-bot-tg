"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import {
  Bot,
  Inbox as InboxIcon,
  LayoutDashboard,
  Link2,
  LogOut,
  MessageCircle,
  Radio,
  Send,
  Tags,
  Workflow as WorkflowIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { api, getToken, setToken, UnauthorizedError } from "@/lib/client";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/inbox", label: "Inbox", icon: InboxIcon },
  { href: "/telegram", label: "Telegram", icon: MessageCircle },
  { href: "/published", label: "Published", icon: Send },
  { href: "/workflow", label: "Workflow", icon: WorkflowIcon },
  { href: "/channels", label: "Channels", icon: Radio },
  { href: "/categories", label: "Categories", icon: Tags },
  { href: "/accounts", label: "Social Accounts", icon: Link2 },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [conn, setConn] = useState<{ tg: boolean; llm: boolean; llmModel?: string | null } | null>(null);
  const [inboxCount, setInboxCount] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const me = await api<{ authorized: boolean }>("/me");
        if (!me.authorized) {
          router.replace("/login");
          return;
        }
        if (!alive) return;
        setReady(true);
        try {
          const s = await api<any>("/stats");
          if (alive) {
            setConn({ tg: s.telegram_connected, llm: s.llm?.available ?? false, llmModel: s.llm?.model ?? null });
            setInboxCount(s.ready || 0);
          }
        } catch {
          /* pages surface their own errors; the shell doesn't need stats */
        }
      } catch (ex) {
        if (ex instanceof UnauthorizedError) router.replace("/login");
        else if (alive) setReady(true); // server hiccup: show the shell, pages will report
      }
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  // keep the inbox badge and status footer fresh
  useEffect(() => {
    if (!ready) return;
    const t = setInterval(async () => {
      try {
        const s = await api<any>("/stats");
        setInboxCount(s.ready || 0);
        setConn({ tg: s.telegram_connected, llm: s.llm?.available ?? false, llmModel: s.llm?.model ?? null });
      } catch {
        /* ignore transient refresh failures */
      }
    }, 15000);
    return () => clearInterval(t);
  }, [ready]);

  async function logout() {
    setToken("");
    try {
      await api("/logout", { method: "POST" });
    } catch {
      /* ignore */
    }
    router.replace("/login");
  }

  if (!ready) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3" role="status">
        <Bot className="size-8 text-primary animate-pulse" aria-hidden />
        <span className="text-sm text-muted-foreground">SocialBot</span>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="w-[230px] shrink-0 border-r bg-card flex flex-col">
        <div className="flex items-center gap-2.5 px-5 py-4 border-b font-bold text-lg tracking-tight">
          <Bot className="size-5 text-primary" aria-hidden />
          SocialBot
          <ThemeToggle className="ml-auto size-8 -mr-2 text-muted-foreground" />
        </div>
        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring",
                  active
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground font-normal"
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span>{item.label}</span>
                {item.href === "/inbox" && inboxCount > 0 && (
                  <span className="ml-auto bg-destructive text-destructive-foreground text-[11px] font-semibold tnum px-1.5 py-px rounded-full">
                    {inboxCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="p-3.5 border-t space-y-2">
          <div className="text-xs space-y-1" aria-live="polite">
            <StatusLine
              ok={conn?.tg}
              label="Telegram"
              onText="connected"
              offText="not connected"
            />
            <StatusLine
              ok={conn?.llm}
              label="LLM"
              onText={conn?.llmModel || "active"}
              offText="heuristic mode"
            />
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start text-muted-foreground"
            onClick={logout}
          >
            <LogOut className="size-3.5" aria-hidden />
            Log out
          </Button>
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto p-8">
        <div className="max-w-[1200px] mx-auto">{children}</div>
      </main>
    </div>
  );
}

function StatusLine({
  ok,
  label,
  onText,
  offText,
}: {
  ok: boolean | undefined;
  label: string;
  onText: string;
  offText: string;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span
        className={cn(
          "size-1.5 rounded-full shrink-0",
          ok === undefined
            ? "bg-muted-foreground/40"
            : ok
              ? "bg-emerald-500 dark:bg-emerald-400"
              : "bg-amber-500 dark:bg-amber-400"
        )}
        aria-hidden
      />
      <span className="text-muted-foreground">
        {label}: {ok === undefined ? "checking…" : ok ? onText : offText}
      </span>
    </div>
  );
}
