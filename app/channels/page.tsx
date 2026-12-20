"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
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
import { api } from "@/lib/client";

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
  const [rows, setRows] = useState<Channel[]>([]);
  const [editing, setEditing] = useState<Channel | "new" | null>(null);

  const load = useCallback(() => {
    api<Channel[]>("/channels").then(setRows).catch((e) => toast.error(e.message));
  }, []);
  useEffect(load, [load]);

  async function del(id: number) {
    if (!confirm("Delete this channel and all its posts?")) return;
    try {
      await api(`/channels/${id}`, { method: "DELETE" });
      toast.success("Deleted");
      load();
    } catch (ex: any) {
      toast.error(ex.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Channels</h1>
        <Button onClick={() => setEditing("new")}>+ Add channel</Button>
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
        {rows.length === 0 && (
          <Card className="p-8 text-center text-muted-foreground text-sm">
            No channels yet — add one or let the bot auto-register channels it&apos;s added to.
          </Card>
        )}
        {rows.map((c) => (
          <div key={c.id} className="flex items-center gap-4 rounded-xl border bg-card px-5 py-4">
            <div className="flex-1 min-w-0">
              <div className="font-semibold">
                {c.enabled ? "📡" : "⏸"} {c.title}{" "}
                {c.username && <span className="text-muted-foreground font-normal">@{c.username}</span>}
              </div>
              <div className="text-xs text-muted-foreground truncate">
                {c.description || c.chat_id} · {c.post_count} posts · lang: {c.default_language}
              </div>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <Button size="sm" variant="outline" onClick={() => setEditing(c)}>
                Edit
              </Button>
              <Button size="sm" variant="destructive" onClick={() => del(c.id)}>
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
    if (!chatId.trim()) return toast.error("Chat ID required");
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
      toast.success("Saved ✓");
      onSaved();
    } catch (ex: any) {
      toast.error(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{channel ? `Edit @${channel.username || channel.title}` : "Add channel"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3.5">
          <div>
            <Label>Chat ID</Label>
            <Input
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              disabled={!!channel}
              placeholder="-1001234567890"
              className="mt-1.5"
            />
          </div>
          <div>
            <Label>Title</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label>Username (no @)</Label>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label>Description / topic (used for filtering context)</Label>
            <Textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label>Default language</Label>
            <select
              className="mt-1.5 w-full h-9 rounded-md border border-input bg-background px-3 text-sm"
              value={lang}
              onChange={(e) => setLang(e.target.value)}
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
          <Button onClick={save} disabled={busy}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
