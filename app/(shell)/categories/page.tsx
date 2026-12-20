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

type Category = { id: number; name: string; description: string | null; color: string; enabled: boolean };

export default function CategoriesPage() {
  const [rows, setRows] = useState<Category[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Category | "new" | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await api<Category[]>("/categories"));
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

  async function del(c: Category) {
    if (!confirm(`Delete category “${c.name}”? Existing posts keep their label text.`)) return;
    try {
      await api(`/categories/${c.id}`, { method: "DELETE" });
      toast.success(`Deleted ${c.name}`);
      load();
    } catch (ex: any) {
      toast.error(`Couldn't delete the category: ${ex.message}`);
    }
  }

  const showError = loadError && rows === null;
  const showEmpty = rows !== null && rows.length === 0;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Categories</h1>
          <p className="text-sm text-muted-foreground mt-1">
            The taxonomy the pipeline assigns to every post.
          </p>
        </div>
        <Button onClick={() => setEditing("new")}>Add category</Button>
      </div>

      <div className="space-y-2.5">
        {showError && <ErrorState what="categories" error={loadError} onRetry={load} />}
        {rows === null && !showError && <ListSkeleton rows={5} />}
        {showEmpty && (
          <Card className="p-8 text-center">
            <p className="text-sm font-medium">No categories yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Add categories to give the pipeline a vocabulary for sorting posts.
            </p>
            <Button variant="outline" size="sm" className="mt-4" onClick={() => setEditing("new")}>
              Add category
            </Button>
          </Card>
        )}
        {(rows || []).map((c) => (
          <div
            key={c.id}
            className="row-hover flex items-center gap-4 rounded-xl border bg-card px-5 py-4 transition-colors"
          >
            <span className="w-3.5 h-3.5 rounded shrink-0" style={{ background: c.color }} aria-hidden />
            <div className="flex-1 min-w-0">
              <div className="font-medium">
                {c.name}{" "}
                {!c.enabled && (
                  <span className="text-muted-foreground text-[11px] uppercase tracking-wider font-normal">
                    Disabled
                  </span>
                )}
              </div>
              <div className="text-xs text-muted-foreground truncate">{c.description}</div>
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
    if (!name.trim()) return toast.error("Enter a category name");
    setBusy(true);
    try {
      const body = { name: name.trim(), description: desc.trim() || null, color, enabled };
      if (category) await api(`/categories/${category.id}`, { method: "PATCH", body });
      else await api("/categories", { method: "POST", body });
      toast.success(category ? "Category saved" : "Category added");
      onSaved();
    } catch (ex: any) {
      toast.error(`Couldn't save the category: ${ex.message}`);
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
            <Label htmlFor="cat-name">Name</Label>
            <Input id="cat-name" name="name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label htmlFor="cat-desc">Description</Label>
            <Textarea id="cat-desc" name="description" rows={2} value={desc} onChange={(e) => setDesc(e.target.value)} className="mt-1.5" />
          </div>
          <div>
            <Label htmlFor="cat-color">Color</Label>
            <Input id="cat-color" name="color" type="color" value={color} onChange={(e) => setColor(e.target.value)} className="mt-1.5 h-10" />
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
