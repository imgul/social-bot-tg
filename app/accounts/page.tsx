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

type Account = {
  id: number;
  platform: string;
  name: string;
  enabled: boolean;
  has_credentials: boolean;
  config: Record<string, any>;
};

const PLATFORMS = ["x", "linkedin", "instagram", "facebook", "whatsapp", "telegram"];
const LABELS: Record<string, string> = {
  x: "𝕏 X / Twitter", linkedin: "💼 LinkedIn", instagram: "📸 Instagram",
  facebook: "👤 Facebook", whatsapp: "💬 WhatsApp Channel", telegram: "✈️ Telegram channel",
};
const HINTS: Record<string, string> = {
  x: "access_token (OAuth2 user context bearer)",
  linkedin: "access_token + author_urn (urn:li:person:xxxx)",
  instagram: "access_token + user_id + image_url",
  facebook: "page_access_token + page_id",
  whatsapp: "webhook_url (bridge to WhatsApp Business API)",
  telegram: "chat_id (target channel) + bot_token",
};

export default function AccountsPage() {
  const [rows, setRows] = useState<Account[]>([]);
  const [editing, setEditing] = useState<Account | "new" | null>(null);

  const load = useCallback(() => {
    api<Account[]>("/social-accounts").then(setRows).catch((e) => toast.error(e.message));
  }, []);
  useEffect(load, [load]);

  async function del(id: number) {
    if (!confirm("Disconnect this account?")) return;
    try {
      await api(`/social-accounts/${id}`, { method: "DELETE" });
      load();
    } catch (ex: any) {
      toast.error(ex.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Social accounts</h1>
        <Button onClick={() => setEditing("new")}>+ Connect account</Button>
      </div>

      <Card className="p-4 text-sm text-muted-foreground leading-relaxed border-primary/30">
        Posts are published to every <strong className="text-foreground">enabled</strong> account.
        Without credentials an account runs in <strong className="text-foreground">dry-run</strong>{" "}
        mode — it records what would have been posted without calling the network.
      </Card>

      <div className="space-y-2.5">
        {rows.length === 0 && (
          <Card className="p-8 text-center text-muted-foreground text-sm">
            No social accounts connected yet.
          </Card>
        )}
        {rows.map((a) => (
          <div key={a.id} className="flex items-center gap-4 rounded-xl border bg-card px-5 py-4">
            <div className="flex-1 min-w-0">
              <div className="font-semibold">
                {a.enabled ? "🔗" : "⏸"} {LABELS[a.platform] || a.platform} — {a.name || "default"}
              </div>
              <div className="text-xs text-muted-foreground truncate">
                {HINTS[a.platform]} ·{" "}
                {a.has_credentials ? "credentials set" : "dry-run (no credentials)"}
              </div>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <Button size="sm" variant="outline" onClick={() => setEditing(a)}>
                Edit
              </Button>
              <Button size="sm" variant="destructive" onClick={() => del(a.id)}>
                Delete
              </Button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <AccountDialog
          account={editing === "new" ? null : editing}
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

function AccountDialog({
  account,
  onClose,
  onSaved,
}: {
  account: Account | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [platform, setPlatform] = useState(account?.platform || "x");
  const [name, setName] = useState(account?.name || "");
  const [config, setConfig] = useState(JSON.stringify(account?.config || {}, null, 2));
  const [enabled, setEnabled] = useState(account?.enabled ?? true);
  const [busy, setBusy] = useState(false);

  async function save() {
    let cfg: Record<string, any>;
    try {
      cfg = JSON.parse(config || "{}");
    } catch {
      return toast.error("Invalid JSON");
    }
    setBusy(true);
    try {
      const body = { platform: account?.platform || platform, name, enabled, config: cfg };
      if (account) await api(`/social-accounts/${account.id}`, { method: "PATCH", body });
      else await api("/social-accounts", { method: "POST", body });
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
          <DialogTitle>{account ? "Edit account" : "Connect social account"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3.5">
          <div>
            <Label>Platform</Label>
            <select
              className="mt-1.5 w-full h-9 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
              value={platform}
              disabled={!!account}
              onChange={(e) => setPlatform(e.target.value)}
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {LABELS[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label>Label</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My brand account"
              className="mt-1.5"
            />
          </div>
          <div>
            <Label>
              Config (JSON) — keys: {HINTS[account?.platform || platform]}
            </Label>
            <Textarea
              rows={6}
              className="mt-1.5 font-mono text-xs"
              value={config}
              onChange={(e) => setConfig(e.target.value)}
              placeholder='{"access_token": "..."}'
            />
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
