"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, getToken, setToken, UnauthorizedError } from "@/lib/client";
import { cn } from "@/lib/utils";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: "📊" },
  { href: "/inbox", label: "Inbox", icon: "📥" },
  { href: "/published", label: "Published", icon: "🚀" },
  { href: "/workflow", label: "Workflow", icon: "⚙️" },
  { href: "/channels", label: "Channels", icon: "📡" },
  { href: "/categories", label: "Categories", icon: "🏷️" },
  { href: "/accounts", label: "Social Accounts", icon: "🔗" },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [ready, setReady] = useState(false);
  const [conn, setConn] = useState<{ tg: boolean; llm: boolean } | null>(null);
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
        setReady(true);
        const s = await api<any>("/stats");
        if (alive) {
          setConn({ tg: s.telegram_connected, llm: s.llm_available });
          setInboxCount(s.ready || 0);
        }
      } catch (ex) {
        if (ex instanceof UnauthorizedError) router.replace("/login");
      }
    })();
    return () => {
      alive = false;
    };
  }, [router]);

  // refresh inbox badge when on inbox-adjacent pages
  useEffect(() => {
    if (!ready) return;
    const t = setInterval(async () => {
      try {
        const s = await api<any>("/stats");
        setInboxCount(s.ready || 0);
        setConn({ tg: s.telegram_connected, llm: s.llm_available });
      } catch {
        /* ignore */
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
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Loading…
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden">
      <aside className="w-[230px] shrink-0 border-r bg-card flex flex-col">
        <div className="flex items-center gap-2.5 px-5 py-4 border-b font-bold text-lg">
          <span className="text-xl">🤖</span> SocialBot
        </div>
        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                )}
              >
                <span>{item.icon}</span>
                <span>{item.label}</span>
                {item.href === "/inbox" && inboxCount > 0 && (
                  <span className="ml-auto bg-destructive text-destructive-foreground text-[11px] font-bold px-1.5 py-px rounded-full">
                    {inboxCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className="p-3.5 border-t space-y-2">
          <div className="text-xs">
            <div className={conn?.tg ? "text-emerald-400" : "text-amber-400"}>
              ● Telegram: {conn?.tg ? "connected" : "demo mode"}
            </div>
            <div className={conn?.llm ? "text-emerald-400" : "text-amber-400"}>
              ● LLM: {conn?.llm ? "active" : "heuristic mode"}
            </div>
          </div>
          <Button variant="ghost" size="sm" className="w-full justify-start text-muted-foreground" onClick={logout}>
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
