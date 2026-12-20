import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STYLES: Record<string, string> = {
  ready: "bg-amber-600/20 text-amber-400 border-transparent",
  approved: "bg-primary/20 text-primary border-transparent",
  published: "bg-emerald-600/20 text-emerald-400 border-transparent",
  filtered: "bg-destructive/20 text-destructive border-transparent",
  processing: "bg-violet-600/20 text-violet-400 border-transparent",
  failed: "bg-destructive/25 text-destructive border-transparent",
  new: "bg-secondary text-muted-foreground border-transparent",
  sent: "bg-emerald-600/20 text-emerald-400 border-transparent",
  skipped: "bg-secondary text-muted-foreground border-transparent",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("uppercase text-[10px] font-semibold tracking-wide tnum", STYLES[status], className)}>
      {status}
    </Badge>
  );
}
