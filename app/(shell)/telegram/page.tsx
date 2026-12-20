"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Bot,
  Download,
  KeyRound,
  Plug,
  PlugZap,
  RefreshCw,
  Radio,
  Unplug,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ErrorState, FormSkeleton } from "@/components/async-state";
import { api, timeAgo, UnauthorizedError } from "@/lib/client";

type Status = {
  account: { connected: boolean; phone?: string; connected_at?: string };
  bot: { connected: boolean; username?: string };
};

type Channel = {
  chat_id: string;
  entity_id: number;
  access_hash: number;
  title: string;
  username: string | null;
  followed: boolean;
};

export default function TelegramPage() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // login flow
  const [step, setStep] = useState<"idle" | "code">("idle");
  const [apiId, setApiId] = useState("");
  const [apiHash, setApiHash] = useState("");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState("");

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
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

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

  // auto-load channels once connected
  useEffect(() => {
    if (status?.account.connected && channels === null) loadChannels();
  }, [status, channels, loadChannels]);

  // background sync while this page is open (plus daily cron + manual check)
  useEffect(() => {
    if (!status?.account.connected) return;
    const tick = async () => {
      try {
        const r = await api<{ new_posts: number }>("/telegram/sync", { method: "POST" });
        if (r.new_posts > 0) toast.success(`Found ${r.new_posts} new post${r.new_posts > 1 ? "s" : ""}`);
        setLastCheck(Date.now());
      } catch {
        /* silent background check */
      }
    };
    pollRef.current = setInterval(tick, 60_000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [status?.account.connected]);

  // ---------------------------------------------------------------- auth actions

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      await api("/telegram/connect", {
        method: "POST",
        body: { action: "requestCode", api_id: Number(apiId), api_hash: apiHash, phone },
      });
      setStep("code");
      toast.success(`Login code sent to ${phone}`);
    } catch (ex: any) {
      setAuthError(fail(ex, "Couldn't send the login code."));
    } finally {
      setAuthBusy(false);
    }
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError("");
    try {
      const r = await api<{ phone: string }>("/telegram/connect", {
        method: "POST",
        body: { action: "confirm", code },
      });
      toast.success(`Connected as ${r.phone}`);
      setStep("idle");
      setCode("");
      await loadStatus();
    } catch (ex: any) {
      setAuthError(fail(ex, "Couldn't confirm the code."));
    } finally {
      setAuthBusy(false);
    }
  }

  async function disconnect() {
    setAuthBusy(true);
    try {
      await api("/telegram/connect", { method: "POST", body: { action: "disconnect" } });
      toast.success("Telegram account disconnected");
      setChannels(null);
      setStep("idle");
      await loadStatus();
    } catch (ex: any) {
      toast.error(fail(ex, "Couldn't disconnect.") as string);
    } finally {
      setAuthBusy(false);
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
      toast.error(fail(ex, "Couldn't connect the bot.") as string);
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
      toast.error(fail(ex, "Couldn't disconnect the bot.") as string);
    } finally {
      setBotBusy(false);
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
      toast.error(fail(ex, "Import failed.") as string);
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
      if (!silent) toast.error(fail(ex, "Couldn't run the pipeline.") as string);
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
      toast.success(follow ? `Following ${ch.title} — new posts will be checked automatically` : `Unfollowed ${ch.title}`);
    } catch (ex: any) {
      toast.error(fail(ex, "Couldn't update the channel.") as string);
    }
  }

  async function checkNow() {
    setSyncing(true);
    try {
      const r = await api<{ new_posts: number; processed: number }>("/telegram/sync", { method: "POST" });
      setLastCheck(Date.now());
      if (r.new_posts > 0) toast.success(`Found ${r.new_posts} new post${r.new_posts > 1 ? "s" : ""}`);
      else toast.success("No new posts since the last check");
    } catch (ex: any) {
      toast.error(fail(ex, "Check failed.") as string);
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

  const connected = status?.account.connected;

  return (
    <div className="space-y-6">
      <PageHeader />

      {/* ------------------------------------------------ account */}
      <Card>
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
            Link your account (not a bot) to read posts from every channel you're in — full history import plus
            automatic checks for new posts.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {!connected && step === "idle" && (
            <form onSubmit={requestCode} className="space-y-3">
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="tg-api-id">API id</Label>
                  <Input
                    id="tg-api-id"
                    name="api_id"
                    inputMode="numeric"
                    placeholder="123456"
                    value={apiId}
                    onChange={(e) => setApiId(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tg-api-hash">API hash</Label>
                  <Input
                    id="tg-api-hash"
                    name="api_hash"
                    placeholder="32-char hash"
                    value={apiHash}
                    onChange={(e) => setApiHash(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="tg-phone">Phone number</Label>
                  <Input
                    id="tg-phone"
                    name="phone"
                    type="tel"
                    placeholder="+92 300 1234567"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Get the API id and hash free at{" "}
                <a
                  href="https://my.telegram.org"
                  target="_blank"
                  rel="noreferrer"
                  className="underline underline-offset-2 hover:text-foreground"
                >
                  my.telegram.org
                </a>{" "}
                → API development tools. Telegram then sends you a login code in the app.
              </p>
              {authError && (
                <p className="text-sm text-destructive" role="alert">
                  {authError}
                </p>
              )}
              <Button type="submit" disabled={authBusy}>
                <Plug className="size-4" aria-hidden />
                {authBusy ? "Sending code…" : "Send login code"}
              </Button>
            </form>
          )}

          {!connected && step === "code" && (
            <form onSubmit={confirmCode} className="space-y-3 max-w-sm">
              <div className="space-y-1.5">
                <Label htmlFor="tg-code">Login code</Label>
                <Input
                  id="tg-code"
                  name="code"
                  inputMode="numeric"
                  placeholder="12345"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  autoFocus
                />
              </div>
              <p className="text-xs text-muted-foreground">
                We sent a code to {phone}. It expires in a few minutes — request a new one if needed.
              </p>
              {authError && (
                <p className="text-sm text-destructive" role="alert">
                  {authError}
                </p>
              )}
              <div className="flex gap-2">
                <Button type="submit" disabled={authBusy}>
                  {authBusy ? "Connecting…" : "Connect account"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setStep("idle");
                    setAuthError("");
                    setCode("");
                  }}
                >
                  Back
                </Button>
              </div>
            </form>
          )}

          {connected && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="text-sm">
                <span className="font-medium">{status?.account.phone}</span>
                {status?.account.connected_at && (
                  <span className="text-muted-foreground"> · linked {timeAgo(status.account.connected_at)}</span>
                )}
              </div>
              <div className="ml-auto flex gap-2">
                <Button variant="outline" size="sm" onClick={loadChannels} disabled={channelsBusy}>
                  <RefreshCw className={`size-3.5 ${channelsBusy ? "animate-spin" : ""}`} aria-hidden />
                  Refresh channels
                </Button>
                <Button variant="ghost" size="sm" onClick={disconnect} disabled={authBusy}>
                  <Unplug className="size-3.5" aria-hidden />
                  Disconnect
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ------------------------------------------------ channels */}
      {connected && (
        <Card>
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
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={checkNow} disabled={syncing || channelsBusy}>
                <RefreshCw className={`size-3.5 ${syncing ? "animate-spin" : ""}`} aria-hidden />
                {syncing ? "Checking…" : "Check for new posts"}
              </Button>
              <Button variant="outline" size="sm" onClick={() => void processRemaining()} disabled={processing}>
                <Download className={`size-3.5 ${processing ? "animate-spin" : ""}`} aria-hidden />
                {processing ? "Running pipeline…" : "Run pipeline on queued posts"}
              </Button>
            </div>

            {channelsError && (
              <ErrorState what="channel list" error={channelsError} onRetry={loadChannels} />
            )}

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
                        <Download className={`size-3.5 ${busyThis ? "animate-spin" : ""}`} aria-hidden />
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

      {/* ------------------------------------------------ bot */}
      <Card>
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
            Optional but recommended for channels you own: add the bot as an admin and new posts arrive instantly via
            webhook (no checking required). The account connection above covers history and channels you've merely
            joined.
          </p>
        </CardHeader>
        <CardContent>
          {status?.bot.connected ? (
            <div className="flex items-center gap-3">
              <p className="text-sm text-muted-foreground flex-1">
                Webhook is live — posts from channels where this bot is admin flow straight into the pipeline.
              </p>
              <Button variant="ghost" size="sm" onClick={removeBot} disabled={botBusy}>
                <Unplug className="size-3.5" aria-hidden />
                Remove bot
              </Button>
            </div>
          ) : (
            <form onSubmit={saveBot} className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5 flex-1 min-w-[280px]">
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
              <Button type="submit" disabled={botBusy}>
                <PlugZap className="size-4" aria-hidden />
                {botBusy ? "Connecting…" : "Connect bot"}
              </Button>
            </form>
          )}
          <p className="text-xs text-muted-foreground mt-3">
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
        </CardContent>
      </Card>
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
