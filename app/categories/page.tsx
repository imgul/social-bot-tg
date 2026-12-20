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

type Category = { id: number; name: string; description: string | null; color: string; enabled: boolean };

export default function CategoriesPage() {
  const [rows, setRows] = useState<Category[]>([]);
  const [editing, setEditing] = useState<Category | "new" | null>(null);

  const load = useCallback(() => {
    api<Category[]>("/categories").then(setRows).catch((e) => toast.error(e.message));
  }, []);
  useEffect(load, [load]);

  async function del(id: number) {
    if (!confirm("Delete category?")) return;
    try {
      await api(`/categories/${id}`, { method: "DELETE" });
      load();
    } catch (ex: any) {
      toast.error(ex.message);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Categories</h1>
        <Button onClick={() => setEditing("new")}>+ Add category</Button>
      </div>

      <div className="space-y-2.5">
        {rows.map((c) => (
          <div key={c.id} className="flex items-center gap-4 rounded-xl border bg-card px-5 py-4">
            <span className="w-3.5 h-3.5 rounded shrink-0" style={{ background: c.color }} />
            <div className="flex-1 min-w-0">
              <div className="font-semibold">
                {c.name} {!c.enabled && <span className="text-destructive text-xs font-normal">disabled</span>}
              </div>
              <div className="text-xs text-muted-foreground truncate">{c.description}</div>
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
        <CategoryDialog
          category={editing === "new" ? null : editing}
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

function CategoryDialog({
  category,
  onClose,
  onSaved,
}: {
  category: Category | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(category?.name || "");
  const [desc, setDesc] = useState(category?.description || "");
  const [color, setColor] = useState(category?.color || "#5b8def");
  const [enabled, setEnabled] = useState(category?.enabled ?? true);
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!name.trim()) return toast.error("Name required");
    setBusy(true);
    try {
      const body = { name: name.trim(), description: desc.trim() || null, color, enabled };
      if (category) await api(`/categories/${category.id}`, { method: "PATCH", body });
      else await api("/categories", { method: "POST", body });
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
          <DialogTitle>{category ? "Edit category" : "Add category"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3.5">
          <div>
            <Label>Name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label>Description</Label>
            <Textarea rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label>Color</Label>
            <Input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="mt-1.5 h-10" />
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
