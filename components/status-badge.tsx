import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const STYLES: Record<string, string> = {
  ready: "bg-amber-600/15 text-amber-700 dark:bg-amber-600/20 dark:text-amber-400 border-transparent",
  approved: "bg-primary/15 text-primary border-transparent",
  published: "bg-emerald-600/15 text-emerald-700 dark:bg-emerald-600/20 dark:text-emerald-400 border-transparent",
  filtered: "bg-destructive/15 text-destructive border-transparent",
  processing: "bg-violet-600/15 text-violet-700 dark:bg-violet-600/20 dark:text-violet-400 border-transparent",
  failed: "bg-destructive/25 text-destructive border-transparent",
  new: "bg-secondary text-muted-foreground border-transparent",
  sent: "bg-emerald-600/15 text-emerald-700 dark:bg-emerald-600/20 dark:text-emerald-400 border-transparent",
  skipped: "bg-secondary text-muted-foreground border-transparent",
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("uppercase text-[10px] font-semibold tracking-wide tnum", STYLES[status], className)}>
      {status}
    </Badge>
  );
}
