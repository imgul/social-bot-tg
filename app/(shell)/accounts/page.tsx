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
import { ErrorState, ListSkeleton } from "@/components/async-state";
import { api, UnauthorizedError } from "@/lib/client";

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
  x: "X / Twitter", linkedin: "LinkedIn", instagram: "Instagram",
  facebook: "Facebook", whatsapp: "WhatsApp Channel", telegram: "Telegram channel",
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
  const [rows, setRows] = useState<Account[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Account | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api<Account[]>("/social-accounts"));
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

  async function del(a: Account) {
    const label = `${LABELS[a.platform] || a.platform}${a.name ? ` (${a.name})` : ""}`;
    if (!confirm(`Disconnect ${label}? Publishing to it stops until you reconnect it.`)) return;
    try {
      await api(`/social-accounts/${a.id}`, { method: "DELETE" });
      toast.success(`Disconnected ${label}`);
      load();
    } catch (ex: any) {
      toast.error(`Couldn't disconnect the account: ${ex.message}`);
    }
  }

  const showError = loadError && rows === null;
  const showEmpty = rows !== null && rows.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Social accounts</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Where approved posts get published.
          </p>
        </div>
        <Button onClick={() => setEditing("new")}>Connect account</Button>
      </div>

      <Card className="p-4 text-sm text-muted-foreground leading-relaxed border-primary/30">
        Posts are published to every <strong className="text-foreground">enabled</strong> account.
        Without credentials an account runs in <strong className="text-foreground">dry-run</strong>{" "}
        mode — it records what would have been posted without calling the network.
      </Card>

      <div className="space-y-2.5">
        {showError && <ErrorState what="social accounts" error={loadError} onRetry={load} />}
        {rows === null && !showError && <ListSkeleton rows={3} />}
        {showEmpty && (
          <Card className="p-8 text-center">
            <p className="text-sm font-medium">No social accounts connected</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Connect an account so approved posts have somewhere to go — without credentials,
              publishing stays in dry-run.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => setEditing("new")}>
              Connect account
            </Button>
          </Card>
        )}
        {(rows || []).map((a) => (
          <div
            key={a.id}
            className="row-hover flex items-center gap-4 rounded-xl border bg-card px-5 py-4 transition-colors"
          >
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 font-medium">
                <span
                  className={`size-2 rounded-full shrink-0 ${a.enabled ? "bg-emerald-500 dark:bg-emerald-400" : "bg-muted-foreground/50"}`}
                  aria-hidden
                />
                {LABELS[a.platform] || a.platform} — {a.name || "default"}
              </div>
              <div className="text-xs text-muted-foreground truncate mt-0.5">
                {HINTS[a.platform]} ·{" "}
                {a.has_credentials ? "credentials set" : "dry-run (no credentials)"}
              </div>
            </div>
            <div className="flex gap-1.5 shrink-0">
              <Button size="sm" variant="outline" onClick={() => setEditing(a)}>
                Edit
              </Button>
              <Button size="sm" variant="destructive" onClick={() => del(a)}>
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
      return toast.error("Config isn't valid JSON — check commas, quotes, and brackets.");
    }
    setBusy(true);
    try {
      const body = { platform: account?.platform || platform, name, enabled, config: cfg };
      if (account) await api(`/social-accounts/${account.id}`, { method: "PATCH", body });
      else await api("/social-accounts", { method: "POST", body });
      toast.success(account ? "Account saved" : "Account connected");
      onSaved();
    } catch (ex: any) {
      toast.error(`Couldn't save the account: ${ex.message}`);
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
            <Label htmlFor="acc-platform">Platform</Label>
            <select
              id="acc-platform"
              name="platform"
              className="mt-1.5 w-full h-9 rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60 focus-visible:outline-none focus-visible:ring-1 ring-ring"
              value={platform}
              disabled={!!account}
              onChange={(e) => setPlatform(e.target.value)}
              aria-label="Platform"
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {LABELS[p]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="acc-label">Label</Label>
            <Input
              id="acc-label"
              name="label"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My brand account"
              className="mt-1.5"
            />
          </div>
          <div>
            <Label htmlFor="acc-config">Config (JSON) — keys: {HINTS[account?.platform || platform]}</Label>
            <Textarea
              id="acc-config"
              name="config"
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
          <Button onClick={save} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
