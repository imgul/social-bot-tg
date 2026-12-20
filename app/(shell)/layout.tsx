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
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  MessageCircle,
  Radio,
  Send,
  Tags,
  Workflow as WorkflowIcon,
  X,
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
  { href: "/workflow", label: "Workflow Studio", icon: WorkflowIcon },
  { href: "/workflow/settings", label: "Workflow Settings", icon: Bot },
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
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const isWorkflowStudio = pathname === "/workflow" || (pathname.startsWith("/workflow/") && !pathname.startsWith("/workflow/settings")) || pathname === "/flows" || pathname.startsWith("/flows/");

  // Respect an explicit saved preference. On first visit to Studio only,
  // start collapsed to give the canvas the available width.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("sb_sidebar_collapsed");
      if (saved === "true" || saved === "false") {
        setSidebarCollapsed(saved === "true");
      } else if (isWorkflowStudio) {
        setSidebarCollapsed(true);
        localStorage.setItem("sb_sidebar_collapsed", "true");
      }
    } catch {
      if (isWorkflowStudio) setSidebarCollapsed(true);
    }
  }, [isWorkflowStudio]);

  function toggleSidebar() {
    setSidebarCollapsed((current) => {
      const next = !current;
      try { localStorage.setItem("sb_sidebar_collapsed", String(next)); } catch { /* storage may be unavailable */ }
      return next;
    });
  }

  // close the mobile drawer on navigation and Escape
  useEffect(() => setMenuOpen(false), [pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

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
      {/* mobile top bar */}
      <header className="lg:hidden fixed top-0 inset-x-0 z-40 h-14 border-b bg-card flex items-center gap-3 px-3">
        <Button
          variant="ghost"
          size="sm"
          className="h-9 w-9 p-0"
          aria-label="Open menu"
          onClick={() => setMenuOpen(true)}
        >
          <Menu className="size-5" aria-hidden />
        </Button>
        <span className="flex items-center gap-2 font-bold text-base tracking-tight">
          <Bot className="size-5 text-primary" aria-hidden />
          SocialBot
        </span>
        <ThemeToggle className="ml-auto size-8 text-muted-foreground" />
      </header>
      {menuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/50"
          onClick={() => setMenuOpen(false)}
          aria-hidden
        />
      )}

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-50 w-[260px] shrink-0 border-r bg-card flex flex-col",
          "transition-[width,transform] duration-200 ease-out lg:static lg:translate-x-0",
          sidebarCollapsed ? "lg:w-[68px]" : "lg:w-[230px]",
          menuOpen ? "translate-x-0" : "-translate-x-full"
        )}
      >
        <div className={cn("flex items-center border-b font-bold text-lg tracking-tight", sidebarCollapsed ? "justify-center px-2 py-3" : "gap-2.5 px-5 py-4")}>
          <Bot className="size-5 shrink-0 text-primary" aria-hidden />
          <span className={cn(sidebarCollapsed && "lg:hidden")}>SocialBot</span>
          <span className={cn("ml-auto hidden lg:flex", sidebarCollapsed && "lg:ml-0") }>
            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={toggleSidebar} aria-label={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"} title={sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar"}>
              {sidebarCollapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
            </Button>
          </span>
          {!sidebarCollapsed && <span className="hidden lg:block">
            <ThemeToggle className="size-8 -mr-2 text-muted-foreground" />
          </span>}
          <Button
            variant="ghost"
            size="sm"
            className="lg:hidden ml-auto h-9 w-9 p-0 -mr-2 text-muted-foreground"
            aria-label="Close menu"
            onClick={() => setMenuOpen(false)}
          >
            <X className="size-4" aria-hidden />
          </Button>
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
                onClick={() => setMenuOpen(false)}
                title={sidebarCollapsed ? item.label : undefined}
                className={cn(
                  "relative flex items-center gap-2.5 rounded-lg text-sm transition-colors focus-visible:outline-none focus-visible:ring-1 ring-ring",
                  sidebarCollapsed ? "justify-center px-2 py-2.5" : "px-3 py-2.5",
                  active
                    ? "bg-primary/15 text-primary font-medium"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground font-normal"
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className={cn(sidebarCollapsed && "lg:hidden")}>{item.label}</span>
                {item.href === "/inbox" && inboxCount > 0 && (
                  <span className={cn("bg-destructive text-destructive-foreground text-[11px] font-semibold tnum px-1.5 py-px rounded-full", sidebarCollapsed ? "absolute ml-6 -mt-5" : "ml-auto")}>
                    {inboxCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
        <div className={cn("border-t", sidebarCollapsed ? "flex justify-center p-2" : "space-y-2 p-3.5")}>
          {!sidebarCollapsed && <div className="text-xs space-y-1" aria-live="polite">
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
          </div>}
          <Button
            variant="ghost"
            size="sm"
            className={cn("text-muted-foreground", sidebarCollapsed ? "size-9 justify-center p-0" : "w-full justify-start")}
            onClick={logout}
            title={sidebarCollapsed ? "Log out" : undefined}
            aria-label="Log out"
          >
            <LogOut className="size-3.5" aria-hidden />
            <span className={cn(sidebarCollapsed && "lg:hidden")}>Log out</span>
          </Button>
        </div>
      </aside>
      <main className={cn(
        "flex-1",
        isWorkflowStudio
          ? "min-h-0 overflow-hidden pt-14 lg:pt-0"
          : "overflow-y-auto px-4 pb-6 pt-[68px] sm:px-6 lg:p-8"
      )}>
        <div className={isWorkflowStudio ? "h-full min-h-0" : "mx-auto max-w-[1200px]"}>{children}</div>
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
