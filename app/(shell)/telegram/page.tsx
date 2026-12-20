"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Info,
  KeyRound,
  Loader2,
  Plug,
  PlugZap,
  Radio,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ErrorState, FormSkeleton } from "@/components/async-state";
import { api, copyText, timeAgo, UnauthorizedError } from "@/lib/client";
import { cn } from "@/lib/utils";

type Status = {
  account: { connected: boolean; phone?: string; connected_at?: string };
  bot: { connected: boolean; username?: string };
  webhook?: {
    urlSet: boolean;
    pending: number;
    lastError: string | null;
    allowedUpdates: string[] | null;
  } | null;
  webhookSyncError?: string;
};

type Channel = {
  chat_id: string;
  entity_id: number;
  access_hash: number;
  title: string;
  username: string | null;
  followed: boolean;
};

type BannerType = "success" | "info" | "warning" | "error";
type Banner = { type: BannerType; msg: string } | null;

const WIZ_STEPS = ["Setup", "Credentials", "Verify", "Done"];

// ---------------------------------------------------------------- small parts

function StepBanner({ banner, busy }: { banner: Banner; busy?: boolean }) {
  if (!banner && !busy) return null;
  const b: NonNullable<Banner> = banner ?? { type: "info", msg: "Checking connection…" };
  const styles: Record<BannerType, string> = {
    success:
      "border-emerald-600/30 bg-emerald-600/10 text-emerald-700 dark:bg-emerald-600/15 dark:text-emerald-400",
    info: "border-primary/30 bg-primary/10 text-primary",
    warning:
      "border-amber-600/30 bg-amber-600/10 text-amber-700 dark:bg-amber-600/15 dark:text-amber-400",
    error: "border-destructive/30 bg-destructive/10 text-destructive",
  };
  const icons: Record<BannerType, typeof Info> = {
    success: CheckCircle2,
    info: Info,
    warning: AlertTriangle,
    error: AlertCircle,
  };
  const Icon = icons[b.type];
  return (
    <div
      role={b.type === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm", styles[b.type])}
    >
      {busy ? (
        <Loader2 className="size-4 shrink-0 mt-0.5 animate-spin" aria-hidden />
      ) : (
        <Icon className="size-4 shrink-0 mt-0.5" aria-hidden />
      )}
      <span>{busy ? "Checking connection…" : b.msg}</span>
    </div>
  );
}

function CopyRow({ label, value, mono = true }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-background/60 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className={cn("text-sm truncate", mono && "font-mono")}>{value || "—"}</p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="shrink-0 h-8"
        disabled={!value}
        onClick={async () => {
          await copyText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? (
          <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
        ) : (
          <Copy className="size-3.5" aria-hidden />
        )}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

function WizardStepper({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`Step ${current} of ${WIZ_STEPS.length}`}>
      {WIZ_STEPS.map((label, i) => {
        const n = i + 1;
        const active = current === n;
        const done = current > n;
        return (
          <Fragment key={label}>
            {i > 0 && <div className={cn("h-px flex-1 min-w-4", done ? "bg-primary" : "bg-border")} />}
            <div className="flex items-center gap-1.5">
              <span
                className={cn(
                  "size-5 rounded-full flex items-center justify-center text-[10px] font-semibold shrink-0",
                  done
                    ? "bg-primary text-primary-foreground"
                    : active
                      ? "bg-primary/15 text-primary ring-1 ring-primary/50"
                      : "bg-secondary text-muted-foreground"
                )}
                aria-hidden
              >
                {done ? <Check className="size-3" /> : n}
              </span>
              <span
                className={cn(
                  "text-xs hidden sm:inline",
                  active ? "text-foreground font-medium" : "text-muted-foreground"
                )}
              >
                {label}
              </span>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------- page

export default function TelegramPage() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // wizard
  const [setup, setSetup] = useState(false);
  const [wizStep, setWizStep] = useState(1);
  const [apiId, setApiId] = useState("");
  const [apiHash, setApiHash] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [banner, setBanner] = useState<Banner>(null);
  const [busy, setBusy] = useState(false);
  const [origin, setOrigin] = useState("");

  // bot
  const [botToken, setBotToken] = useState("");
  const [botBusy, setBotBusy] = useState(false);

  // channels
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [channelsError, setChannelsError] = useState<string | null>(null);
  const [channelsBusy, setChannelsBusy] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [importInfo, setImportInfo] = useState<Record<string, { imported: number; before: number | null }>>({});
  const [syncing, setSyncing] = useState(false);
  const [lastCheck, setLastCheck] = useState<number | null>(null);
  const [processing, setProcessing] = useState(false);

  useEffect(() => setOrigin(window.location.origin), []);

  const fail = useCallback(
    (ex: any, fallback: string) => {
      if (ex instanceof UnauthorizedError) {
        router.replace("/login");
        return;
      }
      return ex?.message || fallback;
    },
    [router]
  );

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await api<Status>("/telegram/connect"));
      setLoadError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        router.replace("/login");
        return;
      }
      setLoadError(fail(ex, "Couldn't load connection status."));
    }
  }, [fail, router]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  const loadChannels = useCallback(async () => {
    setChannelsBusy(true);
    setChannelsError(null);
    try {
      const r = await api<{ channels: Channel[] }>("/telegram/channels");
      setChannels(r.channels);
    } catch (ex: any) {
      const msg = fail(ex, "Couldn't list channels.");
      if (msg) setChannelsError(msg);
    } finally {
      setChannelsBusy(false);
    }
  }, [fail]);

  useEffect(() => {
    if (status?.account.connected && channels === null) loadChannels();
  }, [status, channels, loadChannels]);

  // background sync while this page is open
  useEffect(() => {
    if (!status?.account.connected) return;
    const t = setInterval(async () => {
      try {
        const r = await api<{ new_posts: number }>("/telegram/sync", { method: "POST" });
        if (r.new_posts > 0) toast.success(`Found ${r.new_posts} new post${r.new_posts > 1 ? "s" : ""}`);
        setLastCheck(Date.now());
      } catch {
        /* silent */
      }
    }, 60_000);
    return () => clearInterval(t);
  }, [status?.account.connected]);

  const connected = status?.account.connected;

  function openWizard() {
    setBanner(null);
    setWizStep(1);
    setSetup(true);
  }

  function resetWizard() {
    setWizStep(1);
    setApiId("");
    setApiHash("");
    setPhone("");
    setCode("");
    setCodeSent(false);
    setBanner(null);
  }

  function scrollToChannels() {
    document.getElementById("channels")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------------------------------------------------------------- wizard actions

  async function sendCode() {
    setBusy(true);
    setBanner(null);
    try {
      await api("/telegram/connect", {
        method: "POST",
        body: { action: "requestCode", api_id: Number(apiId), api_hash: apiHash.trim(), phone: phone.trim() },
      });
      setCodeSent(true);
      setBanner({ type: "info", msg: `Login code sent to ${phone.trim()} — open Telegram; it's a message from the official Telegram account.` });
    } catch (ex: any) {
      setBanner({ type: "error", msg: fail(ex, "Couldn't send the login code.") || "Couldn't send the login code." });
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    setBusy(true);
    setBanner(null);
    try {
      const r = await api<{ phone: string }>("/telegram/connect", {
        method: "POST",
        body: { action: "confirm", code },
      });
      setBanner({ type: "success", msg: `Connected as ${r.phone}.` });
      setWizStep(4);
      await loadStatus();
    } catch (ex: any) {
      const msg = fail(ex, "Couldn't verify the code.") || "Couldn't verify the code.";
      if (msg.toLowerCase().includes("two-factor")) {
        setBanner({ type: "warning", msg });
        setWizStep(4);
      } else {
        setBanner({ type: "error", msg }); // stay on step 3 so the code can be re-entered
      }
    } finally {
      setBusy(false);
    }
  }

  // ---------------------------------------------------------------- bot actions

  async function saveBot(e: React.FormEvent) {
    e.preventDefault();
    setBotBusy(true);
    try {
      const r = await api<{ username: string }>("/telegram/connect", {
        method: "POST",
        body: { action: "saveBot", token: botToken },
      });
      toast.success(`@${r.username} connected — webhook is live`);
      setBotToken("");
      await loadStatus();
    } catch (ex: any) {
      toast.error(fail(ex, "Couldn't connect the bot.") || "Couldn't connect the bot.");
    } finally {
      setBotBusy(false);
    }
  }

  async function removeBot() {
    setBotBusy(true);
    try {
      await api("/telegram/connect", { method: "POST", body: { action: "removeBot" } });
      toast.success("Bot disconnected");
      await loadStatus();
    } catch (ex: any) {
      toast.error(fail(ex, "Couldn't disconnect the bot.") || "Couldn't disconnect the bot.");
    } finally {
      setBotBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await api("/telegram/connect", { method: "POST", body: { action: "disconnect" } });
      toast.success("Telegram account disconnected");
      setChannels(null);
      resetWizard();
      await loadStatus();
    } catch (ex: any) {
      toast.error(fail(ex, "Couldn't disconnect.") || "Couldn't disconnect.");
    } finally {
      setBusy(false);
    }
  }

  // ---------------------------------------------------------------- channel actions

  async function importChannel(ch: Channel, before?: number | null) {
    setImporting(ch.chat_id);
    try {
      const r = await api<{ imported: number; next_before_id: number | null }>("/telegram/import", {
        method: "POST",
        body: {
          entity_id: ch.entity_id,
          access_hash: ch.access_hash,
          title: ch.title,
          username: ch.username,
          limit: 100,
          ...(before ? { before_id: before } : {}),
        },
      });
      setImportInfo((m) => ({
        ...m,
        [ch.chat_id]: {
          imported: (m[ch.chat_id]?.imported || 0) + r.imported,
          before: r.next_before_id,
        },
      }));
      toast.success(`Imported ${r.imported} post${r.imported === 1 ? "" : "s"} from ${ch.title}`);
      if (r.imported > 0) void processRemaining(true);
    } catch (ex: any) {
      toast.error(fail(ex, "Import failed.") || "Import failed.");
    } finally {
      setImporting(null);
    }
  }

  async function processRemaining(silent = false) {
    setProcessing(true);
    try {
      let processed = 0;
      let remaining = 0;
      for (let i = 0; i < 6; i++) {
        const r = await api<{ processed: number; remaining: number }>("/posts/run", {
          method: "POST",
          body: { limit: 15 },
        });
        processed += r.processed;
        remaining = r.remaining;
        if (remaining === 0) break;
      }
      if (!silent) {
        toast.success(
          remaining === 0
            ? `Pipeline processed ${processed} post${processed === 1 ? "" : "s"}`
            : `Processed ${processed} — ${remaining} still queued`
        );
      }
    } catch (ex: any) {
      if (!silent) toast.error(fail(ex, "Couldn't run the pipeline.") || "Couldn't run the pipeline.");
    } finally {
      setProcessing(false);
    }
  }

  async function toggleFollow(ch: Channel, follow: boolean) {
    try {
      await api("/telegram/channels", {
        method: "POST",
        body: { action: follow ? "follow" : "unfollow", channel: ch },
      });
      setChannels((list) => (list || []).map((c) => (c.chat_id === ch.chat_id ? { ...c, followed: follow } : c)));
      toast.success(follow ? `Following ${ch.title}` : `Unfollowed ${ch.title}`);
    } catch (ex: any) {
      toast.error(fail(ex, "Couldn't update the channel.") || "Couldn't update the channel.");
    }
  }

  async function checkNow() {
    setSyncing(true);
    try {
      const r = await api<{ new_posts: number }>("/telegram/sync", { method: "POST" });
      setLastCheck(Date.now());
      if (r.new_posts > 0) toast.success(`Found ${r.new_posts} new post${r.new_posts > 1 ? "s" : ""}`);
      else toast.success("No new posts since the last check");
    } catch (ex: any) {
      toast.error(fail(ex, "Check failed.") || "Check failed.");
    } finally {
      setSyncing(false);
    }
  }

  // ---------------------------------------------------------------- render

  if (!status && !loadError) {
    return (
      <div className="space-y-6">
        <PageHeader />
        <FormSkeleton />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="space-y-6">
        <PageHeader />
        <ErrorState what="Telegram connection status" error={loadError} onRetry={loadStatus} />
      </div>
    );
  }

  // ------------------------------------------------ full-page setup flow
  if (setup) {
    return (
      <div className="max-w-2xl space-y-6">

          <div className="space-y-4">
            <WizardStepper current={wizStep} />
            <h1 className="text-2xl font-bold tracking-tight">
              {wizStep === 1 && "Set up your API credentials"}
              {wizStep === 2 && "Enter your credentials"}
              {wizStep === 3 && "Verify your phone number"}
              {wizStep === 4 && "Connection result"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {wizStep === 1 &&
                "One-time setup at my.telegram.org — the values below are exactly what to paste there."}
              {wizStep === 2 && "Copy the App api_id and App api_hash shown after creating the application."}
              {wizStep === 3 && "Telegram sends a login code to your app; enter it to authorize this server."}
              {wizStep === 4 && "Here's how the connection went."}
            </p>
          </div>

          <div className="space-y-4">
            <StepBanner banner={banner} busy={busy && wizStep === 3 && codeSent && !banner} />

            {/* ---- step 1: instructions + copyable app details ---- */}
            {wizStep === 1 && (
              <div className="space-y-3.5">
                <ol className="space-y-2.5 text-sm">
                  <li className="flex items-start gap-2.5">
                    <span className="size-5 rounded-full bg-primary/15 text-primary text-[10px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <div className="flex-1">
                      Open{" "}
                      <a
                        href="https://my.telegram.org/apps"
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2 font-medium"
                      >
                        my.telegram.org
                      </a>{" "}
                      and log in with your Telegram number, then click{" "}
                      <span className="font-medium">API development tools</span> in the top menu.
                      <div className="mt-2">
                        <Button variant="outline" size="sm" asChild>
                          <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">
                            <ExternalLink className="size-3.5" aria-hidden />
                            Open my.telegram.org
                          </a>
                        </Button>
                      </div>
                    </div>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="size-5 rounded-full bg-primary/15 text-primary text-[10px] font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      2
                    </span>
                    <div className="flex-1">
                      Choose <span className="font-medium">Create application</span> and fill it in with these values
                      (each row copies with one click):
                    </div>
                  </li>
                </ol>

                <div className="space-y-2 pl-8">
                  <CopyRow label="App title" value="Social Bot TG" mono={false} />
                  <CopyRow label="Short name (alphanumeric)" value="SocialBotTG" />
                  <CopyRow label="URL" value={origin} />
                  <CopyRow
                    label="Description"
                    value="Connects my Telegram channels to the SocialBot content pipeline for import and publishing."
                    mono={false}
                  />
                  <CopyRow label="Platform" value="Web" mono={false} />
                </div>

                <p className="text-xs text-muted-foreground pl-8">
                  After saving, Telegram shows an <span className="font-medium">App api_id</span> and{" "}
                  <span className="font-medium">App api_hash</span> — keep them ready for the next step.
                </p>
              </div>
            )}

            {/* ---- step 2: credentials ---- */}
            {wizStep === 2 && (
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-api-id">App api_id</Label>
                  <Input
                    id="wiz-api-id"
                    name="api_id"
                    inputMode="numeric"
                    placeholder="123456"
                    value={apiId}
                    onChange={(e) => setApiId(e.target.value)}
                    autoFocus
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-api-hash">App api_hash</Label>
                  <Input
                    id="wiz-api-hash"
                    name="api_hash"
                    className="font-mono"
                    placeholder="32-character hex string"
                    value={apiHash}
                    onChange={(e) => setApiHash(e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Both are shown right after you create the application on my.telegram.org.
                </p>
              </div>
            )}

            {/* ---- step 3: phone + OTP ---- */}
            {wizStep === 3 && (
              <div className="space-y-3.5">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-phone">Phone number with country code</Label>
                  <Input
                    id="wiz-phone"
                    name="phone"
                    type="tel"
                    placeholder="+92 300 1234567"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={codeSent}
                  />
                </div>

                {!codeSent ? (
                  <Button onClick={sendCode} disabled={busy || !phone.trim() || !apiId.trim() || !apiHash.trim()}>
                    {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plug className="size-4" aria-hidden />}
                    {busy ? "Sending…" : "Send login code"}
                  </Button>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="wiz-code">Login code</Label>
                      <Input
                        id="wiz-code"
                        name="code"
                        inputMode="numeric"
                        placeholder="12345"
                        value={code}
                        onChange={(e) => setCode(e.target.value)}
                        autoFocus
                        className="tracking-widest"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Open Telegram — the code arrives as a message from the official Telegram account and expires in
                      about a minute.{" "}
                      <button
                        type="button"
                        className="underline underline-offset-2 hover:text-foreground"
                        onClick={() => {
                          setCodeSent(false);
                          setCode("");
                          setBanner(null);
                        }}
                      >
                        Use a different number
                      </button>
                    </p>
                  </>
                )}
              </div>
            )}

            {/* ---- step 4: result + next steps ---- */}
            {wizStep === 4 && banner?.type === "success" && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">You&apos;re all set. Next steps:</p>
                <ul className="space-y-2 text-sm">
                  {[
                    "Your channel list is loading below — hit Import history on any channel you want.",
                    "Flip Follow on channels whose new posts should be checked automatically.",
                    "Optionally connect a bot in the card above for instant delivery in channels you own.",
                  ].map((t) => (
                    <li key={t} className="flex items-start gap-2.5">
                      <CheckCircle2
                        className="size-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                        aria-hidden
                      />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* ---- footer actions per step ---- */}
          <div className="flex items-center justify-between gap-3 border-t pt-4 flex-wrap">
            <div>
              {wizStep > 1 && wizStep < 4 && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setWizStep(wizStep - 1);
                    if (wizStep - 1 !== 3) setBanner(null);
                  }}
                >
                  <ArrowLeft className="size-3.5" aria-hidden />
                  Back
                </Button>
              )}
              {wizStep === 4 && banner?.type !== "success" && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setWizStep(1);
                    setCodeSent(false);
                    setCode("");
                    setBanner(null);
                  }}
                >
                  <ArrowLeft className="size-3.5" aria-hidden />
                  Start over
                </Button>
              )}
              {wizStep === 1 && (
                <Button variant="ghost" size="sm" onClick={() => setSetup(false)}>
                  Cancel
                </Button>
              )}
            </div>

            {wizStep === 1 && (
              <Button size="sm" onClick={() => setWizStep(2)}>
                I have my credentials
                <ArrowRight className="size-3.5" aria-hidden />
              </Button>
            )}
            {wizStep === 2 && (
              <Button
                size="sm"
                disabled={!apiId.trim() || !apiHash.trim()}
                onClick={() => {
                  setBanner(null);
                  setWizStep(3);
                }}
              >
                Continue to verification
                <ArrowRight className="size-3.5" aria-hidden />
              </Button>
            )}
            {wizStep === 3 && codeSent && (
              <Button size="sm" onClick={verifyCode} disabled={busy || !code.trim()}>
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                {busy ? "Checking…" : "Verify & connect"}
              </Button>
            )}
            {wizStep === 4 && banner?.type === "success" && (
              <Button
                size="sm"
                onClick={() => {
                  setSetup(false);
                  setTimeout(scrollToChannels, 150);
                }}
              >
                Go to channels
                <ArrowRight className="size-3.5" aria-hidden />
              </Button>
            )}
          </div>
              </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader />

      {/* ------------------------------------------------ two methods, side by side */}
      <div className="grid gap-4 md:grid-cols-2">
        {/* account */}
        <Card className="flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="size-4 text-primary" aria-hidden />
              Your Telegram account
              {connected ? (
                <Badge variant="success" className="ml-auto">
                  Connected
                </Badge>
              ) : (
                <Badge variant="secondary" className="ml-auto">
                  Not connected
                </Badge>
              )}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Link your account (not a bot) to read posts from every channel you&apos;re in — full history import plus
              automatic checks for new posts.
            </p>
          </CardHeader>
          <CardContent className="mt-auto flex flex-col gap-3">
            {connected ? (
              <>
                <div className="text-sm">
                  <span className="font-medium">{status?.account.phone}</span>
                  {status?.account.connected_at && (
                    <span className="text-muted-foreground"> · linked {timeAgo(status.account.connected_at)}</span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={scrollToChannels}>
                    <Radio className="size-3.5" aria-hidden />
                    View channels
                  </Button>
                  <Button variant="ghost" size="sm" onClick={disconnect} disabled={busy}>
                    <Unplug className="size-3.5" aria-hidden />
                    Disconnect
                  </Button>
                </div>
              </>
            ) : (
              <Button className="self-start" onClick={openWizard}>
                <Plug className="size-4" aria-hidden />
                Connect account
              </Button>
            )}
          </CardContent>
        </Card>

        {/* bot */}
        <Card className="flex flex-col">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Bot className="size-4 text-primary" aria-hidden />
              Bot for instant delivery
              {status?.bot.connected && status?.bot.username && (
                <Badge variant="success" className="ml-auto">
                  @{status.bot.username}
                </Badge>
              )}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Optional: for channels you own, add the bot as an admin and new posts arrive instantly via webhook — no
              checking required. Works alongside your account connection.
            </p>
          </CardHeader>
          <CardContent className="mt-auto space-y-3">
            {status?.bot.connected ? (
              <div className="flex items-center gap-3">
                {status?.webhookSyncError ? (
                  <p className="text-sm font-medium text-destructive flex-1">
                    Webhook resync failed: {status.webhookSyncError}
                  </p>
                ) : status?.webhook && !status.webhook.urlSet ? (
                  <p className="text-sm font-medium text-destructive flex-1">
                    Webhook not registered — remove and reconnect the bot.
                  </p>
                ) : status?.webhook?.allowedUpdates &&
                  !status.webhook.allowedUpdates.includes("message") ? (
                  <p className="text-sm font-medium text-amber-600 dark:text-amber-500 flex-1">
                    Webhook outdated — retrying…
                  </p>
                ) : status?.webhook?.lastError ? (
                  <p className="text-sm font-medium text-destructive flex-1">
                    Webhook error: {status.webhook.lastError}
                  </p>
                ) : (
                  <p className="text-sm text-muted-foreground flex-1">
                    Webhook is live for channels where this bot is admin.
                  </p>
                )}
                <Button variant="ghost" size="sm" onClick={removeBot} disabled={botBusy}>
                  <Unplug className="size-3.5" aria-hidden />
                  Remove
                </Button>
              </div>
            ) : (
              <>
                <form onSubmit={saveBot} className="flex flex-col sm:flex-row gap-2.5 sm:items-end">
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <Label htmlFor="tg-bot-token">Bot token</Label>
                    <Input
                      id="tg-bot-token"
                      name="bot_token"
                      placeholder="123456789:AAH…"
                      value={botToken}
                      onChange={(e) => setBotToken(e.target.value)}
                      required
                    />
                  </div>
                  <Button type="submit" disabled={botBusy} className="sm:shrink-0">
                    <PlugZap className="size-4" aria-hidden />
                    {botBusy ? "Connecting…" : "Connect bot"}
                  </Button>
                </form>
                <p className="text-xs text-muted-foreground">
                  Create one with{" "}
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2 hover:text-foreground"
                  >
                    @BotFather
                  </a>
                  , then add it as an admin to each channel you want realtime delivery from.
                </p>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ------------------------------------------------ channels */}
      {connected && (
        <Card id="channels" className="scroll-mt-6">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Radio className="size-4 text-primary" aria-hidden />
              Channels in this account
              {lastCheck && (
                <span className="ml-auto text-xs font-normal text-muted-foreground">
                  last check {timeAgo(new Date(lastCheck).toISOString())}
                </span>
              )}
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              Import history from any channel, and follow the ones whose new posts should be checked automatically —
              every minute while this page is open, daily otherwise, or whenever you press Check now.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={checkNow} disabled={syncing || channelsBusy}>
                <RefreshCw className={cn("size-3.5", syncing && "animate-spin")} aria-hidden />
                {syncing ? "Checking…" : "Check for new posts"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void processRemaining()} disabled={processing}>
                <Loader2 className={cn("size-3.5", processing && "animate-spin")} aria-hidden />
                {processing ? "Running pipeline…" : "Run pipeline on queued posts"}
              </Button>
              <Button variant="ghost" size="sm" onClick={loadChannels} disabled={channelsBusy}>
                <RefreshCw className={cn("size-3.5", channelsBusy && "animate-spin")} aria-hidden />
                Refresh list
              </Button>
            </div>

            {channelsError && <ErrorState what="channel list" error={channelsError} onRetry={loadChannels} />}
            {channelsBusy && !channels && <FormSkeleton />}

            {channels && channels.length === 0 && !channelsError && (
              <p className="text-sm text-muted-foreground">
                No channels found in this account — make sure the account is joined to the channels you want.
              </p>
            )}

            {channels && channels.length > 0 && (
              <div className="divide-y">
                {channels.map((ch) => {
                  const info = importInfo[ch.chat_id];
                  const busyThis = importing === ch.chat_id;
                  return (
                    <div key={ch.chat_id} className="flex flex-wrap items-center gap-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium truncate">{ch.title}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {ch.username ? `@${ch.username}` : "private channel"}
                          {info ? ` · ${info.imported} imported` : ""}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyThis || importing !== null}
                        onClick={() => importChannel(ch, info?.before ?? undefined)}
                      >
                        <Download className={cn("size-3.5", busyThis && "animate-spin")} aria-hidden />
                        {busyThis
                          ? "Importing…"
                          : info?.before
                            ? "Import older"
                            : info
                              ? "Import more"
                              : "Import history"}
                      </Button>
                      <label className="flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
                        <Switch
                          checked={ch.followed}
                          onCheckedChange={(v) => toggleFollow(ch, v)}
                          aria-label={`Follow ${ch.title}`}
                        />
                        Follow
                      </label>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      )}

    </div>
  );
}

function PageHeader() {
  return (
    <div>
      <h1 className="text-2xl font-bold">Telegram</h1>
      <p className="text-sm text-muted-foreground mt-1">
        Connect your account for history and followed channels, or a bot for instant delivery.
      </p>
    </div>
  );
}
