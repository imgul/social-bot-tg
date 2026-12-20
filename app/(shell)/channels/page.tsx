"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ErrorState, ListSkeleton } from "@/components/async-state";
import { api, UnauthorizedError } from "@/lib/client";

type Channel = {
  id: number;
  chat_id: string;
  username: string | null;
  title: string;
  description: string | null;
  default_language: string;
  enabled: boolean;
  post_count: number;
};

export default function ChannelsPage() {
  const [rows, setRows] = useState<Channel[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Channel | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api<Channel[]>("/channels"));
      setLoadError(null);
    } catch (ex: any) {
      if (ex instanceof UnauthorizedError) {
        window.location.href = "/login";
        return;
      }
      setLoadError(ex?.message || "The server returned an error.");
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function del(c: Channel) {
    const name = c.username ? `@${c.username}` : c.title;
    if (!confirm(`Delete ${name} and all its posts? This can't be undone.`)) return;
    try {
      await api(`/channels/${c.id}`, { method: "DELETE" });
      toast.success(`Deleted ${name}`);
      load();
    } catch (ex: any) {
      toast.error(`Couldn't delete the channel: ${ex.message}`);
    }
  }

  const showError = loadError && rows === null;
  const showEmpty = rows !== null && rows.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Channels</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Telegram channels feeding the pipeline.
          </p>
        </div>
        <Button onClick={() => setEditing("new")}>Add channel</Button>
      </div>

      <Card className="p-4 text-sm text-muted-foreground leading-relaxed border-primary/30">
        <strong className="text-foreground">How to connect a channel:</strong> open{" "}
        <em>BotFather → /newbot</em>, create a bot, then add it{" "}
        <strong className="text-foreground">as an administrator</strong> of your Telegram channel
        (Telegram doesn&apos;t let bots join as plain members). Every post the bot can see flows
        into this pipeline automatically — or set a webhook at{" "}
        <code className="bg-muted px-1 rounded">/api/telegram/webhook</code>.
      </Card>

      <div className="space-y-2.5">
        {showError && <ErrorState what="channels" error={loadError} onRetry={load} />}
        {rows === null && !showError && <ListSkeleton rows={4} />}
        {showEmpty && (
          <Card className="p-8 text-center">
            <p className="text-sm font-medium">No channels yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Add one manually, or let the bot auto-register channels it&apos;s added to on Telegram.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => setEditing("new")}>
              Add channel
            </Button>
          </Card>
        )}
        {(rows || []).map((c) => (
          <div
            key={c.id}
            className="row-hover flex items-center gap-4 rounded-xl border bg-card px-5 py-4 transition-colors"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <span
                  className={`size-2 rounded-full shrink-0 ${c.enabled ? "bg-emerald-500 dark:bg-emerald-400" : "bg-muted-foreground/50"}`}
                  aria-hidden
                />
                {c.title}
                {c.username && (
                  <span className="text-muted-foreground font-normal">@{c.username}</span>
                )}
                {!c.enabled && (
                  <span className="text-[11px] uppercase tracking-wider text-muted-foreground">Paused</span>
                )}
              </div>
              <div className="text-xs text-muted-foreground truncate mt-0.5">
                {c.description || c.chat_id} · {c.post_count} posts · lang: {c.default_language}
              </div>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <Button size="sm" variant="outline" onClick={() => setEditing(c)}>
                Edit
              </Button>
              <Button size="sm" variant="destructive" onClick={() => del(c)}>
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <ChannelDialog
          channel={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
        />
      )}
    </div>
  );
}

function ChannelDialog({
  channel,
  onClose,
  onSaved,
}: {
  channel: Channel | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [chatId, setChatId] = useState(channel?.chat_id || "");
  const [title, setTitle] = useState(channel?.title || "");
  const [username, setUsername] = useState(channel?.username || "");
  const [desc, setDesc] = useState(channel?.description || "");
  const [lang, setLang] = useState(channel?.default_language || "auto");
  const [enabled, setEnabled] = useState(channel?.enabled ?? true);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!chatId.trim()) return toast.error("Enter the channel's chat ID");
    setBusy(true);
    try {
      const body = {
        chat_id: chatId.trim(),
        title,
        username: username.trim() || null,
        description: desc.trim() || null,
        default_language: lang,
        enabled,
      };
      if (channel) await api(`/channels/${channel.id}`, { method: "PATCH", body });
      else await api("/channels", { method: "POST", body });
      toast.success(channel ? "Channel saved" : "Channel added");
      onSaved();
    } catch (ex: any) {
      toast.error(`Couldn't save the channel: ${ex.message}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{channel ? `Edit ${channel.username ? `@${channel.username}` : channel.title}` : "Add channel"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3.5">
          <div>
            <Label htmlFor="ch-chatid">Chat ID</Label>
            <Input
              id="ch-chatid"
              name="chatid"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              disabled={!!channel}
              placeholder="-1001234567890"
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="ch-title">Title</Label>
            <Input id="ch-title" name="title" value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label htmlFor="ch-username">Username (no @)</Label>
            <Input id="ch-username" name="username" value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label htmlFor="ch-desc">Description / topic (used for filtering context)</Label>
            <Textarea id="ch-desc" name="description" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label htmlFor="ch-lang">Default language</Label>
            <select
              id="ch-lang"
              name="language"
              className="mt-1.5 w-full h-9 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-1 ring-ring"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              aria-label="Default language"
            >
              {["auto", "en", "fa", "ar", "ru", "es", "de", "zh", "hi"].map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2.5 text-sm cursor-pointer">
            <Switch checked={enabled} onCheckedChange={setEnabled} /> Enabled
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
