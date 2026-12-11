import { useCallback, useEffect, useState } from "react";
import { FolderOpen, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { api, type StorageItem, type StorageUsage } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatSize } from "@/lib/files";
import { revealPath } from "@/lib/native";
import { cn } from "@/lib/utils";

const COLORS = [
  "bg-chart-1",
  "bg-chart-2",
  "bg-chart-3",
  "bg-chart-4",
  "bg-chart-5",
  "bg-primary/40",
  "bg-muted-foreground/40",
];

export function StorageSettings() {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [confirm, setConfirm] = useState<StorageItem | null>(null);
  const [clearing, setClearing] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setUsage(await api.storage());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function clear(item: StorageItem) {
    setClearing(item.id);
    setConfirm(null);
    try {
      setUsage(await api.clearStorage(item.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setClearing(null);
    }
  }

  if (!usage) {
    return error ? (
      <p className="text-sm text-destructive" role="alert">{error}</p>
    ) : (
      <p className="text-sm text-muted-foreground">Measuring…</p>
    );
  }

  const sum = usage.items.reduce((n, i) => n + i.bytes, 0) || 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-3xl font-semibold tracking-tight tabular-nums">
            {formatSize(usage.totalBytes)}
          </p>
          <p className="text-sm text-muted-foreground">used on this Mac. Nothing is stored in the cloud.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn(loading && "animate-spin")} /> Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={() => void revealPath(usage.dataRoot)}>
            <FolderOpen /> Show in Finder
          </Button>
        </div>
      </div>

      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label="Storage breakdown"
      >
        {usage.items.map((item, i) =>
          item.bytes > 0 ? (
            <div
              key={item.id}
              className={cn("h-full transition-all", COLORS[i % COLORS.length])}
              style={{ width: `${(item.bytes / sum) * 100}%` }}
              title={`${item.label}: ${formatSize(item.bytes)}`}
            />
          ) : null,
        )}
      </div>

      <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
        {usage.items.map((item, i) => (
          <li key={item.id} className="flex items-center gap-3 px-4 py-3">
            <span className={cn("size-3 shrink-0 rounded-full", COLORS[i % COLORS.length])} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{item.label}</p>
              <p className="text-xs text-muted-foreground">{item.description}</p>
            </div>
            <span className="font-mono text-sm tabular-nums text-muted-foreground">
              {formatSize(item.bytes)}
            </span>
            {item.clearable ? (
              <Button
                size="sm"
                variant="outline"
                disabled={clearing === item.id || item.bytes === 0}
                onClick={() => setConfirm(item)}
              >
                {clearing === item.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
                Clear
              </Button>
            ) : (
              <span className="w-[4.5rem]" />
            )}
          </li>
        ))}
      </ul>

      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        {(
          [
            ["Jobs", usage.counts.jobs],
            ["Companies", usage.counts.companies],
            ["Sources", usage.counts.portals],
            ["Scans", usage.counts.scans],
            ["Activity entries", usage.counts.activity],
            ["Evaluations", usage.counts.evaluations],
          ] as const
        ).map(([label, n]) => (
          <div key={label} className="rounded-xl bg-muted/50 px-4 py-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-lg font-semibold tabular-nums">{n.toLocaleString()}</dd>
          </div>
        ))}
      </dl>

      <p className="break-all font-mono text-xs text-muted-foreground">{usage.dataRoot}</p>
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}

      <Dialog open={confirm != null} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Clear {confirm?.label.toLowerCase()}?</DialogTitle>
            <DialogDescription>{confirm?.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => confirm && void clear(confirm)}>
              Clear
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
