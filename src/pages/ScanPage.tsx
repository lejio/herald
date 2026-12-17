import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { api, type ScanRequest, type ScanRun } from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Kbd } from "@/components/Kbd";
import { ScanParamsFields } from "@/components/ScanParamsFields";
import { Radar } from "lucide-react";
import { EmptyState } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  formatNum,
  formatScanWhen,
  isLiveScanRun,
  scanAdded,
  scanRunKey,
} from "@/lib/scan-run";
import {
  buildScanRequest,
  defaultScanParams,
  type ScanParamsState,
} from "@/lib/scan-params";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { ShortcutDef } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

export function ScanPage({
  running,
  onStartScan,
  onOpenRun,
  openScanSignal,
  refreshSignal,
}: {
  running?: boolean;
  onStartScan: (request: ScanRequest) => void;
  onOpenRun: (runId: string) => void;
  openScanSignal?: number;
  refreshSignal?: number;
}) {
  const [history, setHistory] = useState<ScanRun[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const [params, setParams] = useState<ScanParamsState>(() => {
    try {
      return defaultScanParams(localStorage.getItem("px.scanType") || "portals");
    } catch {
      return defaultScanParams("portals");
    }
  });

  async function refresh() {
    const h = await api.scanHistory(50);
    setHistory(h.runs || []);
  }

  const rows = useMemo(() => {
    if (!running || history.some(isLiveScanRun)) return history;
    // Client-side fallback when the bridge hasn't advertised the live row yet.
    const live: ScanRun = {
      id: "active",
      timestamp: new Date().toISOString(),
      status: "running",
      live: true,
    };
    return [live, ...history];
  }, [history, running]);

  const hasLive = rows.some(isLiveScanRun);

  useEffect(() => {
    if (!openScanSignal) return;
    if (!hasLive) setDialogOpen(true);
  }, [openScanSignal]);

  useEffect(() => {
    if (!refreshSignal) return;
    refresh().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [refreshSignal]);

  useEffect(() => {
    let cancelled = false;
    async function tick() {
      try {
        await refresh();
        if (!cancelled) setError(null);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }
    }
    tick();
    // Poll while a scan is live so the running row stays accurate and
    // disappears promptly when the bridge finishes.
    const ms = hasLive || running ? 2500 : 0;
    const id = ms ? window.setInterval(tick, ms) : 0;
    return () => {
      cancelled = true;
      if (id) window.clearInterval(id);
    };
  }, [running, hasLive]);

  const scanShortcuts: ShortcutDef[] = useMemo(
    () => [
      {
        id: "scan-new",
        label: "New scan",
        group: "Scan",
        keys: [{ key: "n" }],
        when: () => !dialogOpen && !hasLive,
        run: () => setDialogOpen(true),
      },
      {
        id: "scan-submit",
        label: "Start scan",
        group: "Scan",
        keys: [{ key: "Enter", meta: true }],
        allowInInput: true,
        when: () => dialogOpen && !hasLive,
        run: () => {
          const form = document.getElementById(
            "scan-now-form",
          ) as HTMLFormElement | null;
          form?.requestSubmit();
        },
      },
    ],
    [dialogOpen, hasLive],
  );
  useShortcuts(scanShortcuts);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      localStorage.setItem("px.scanType", params.scanType);
    } catch {
      /* ignore */
    }

    setDialogOpen(false);
    onStartScan(buildScanRequest(params));
  }

  return (
    <>
      <PageHeader
        eyebrow="Discover"
        title="Scans"
        description="Each scan pulls fresh jobs from your sources into the pipeline. Press N to start one."
        meta={
          hasLive ? (
            <span className="font-mono text-[10px] text-status-live">live</span>
          ) : (
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              {rows.length} runs
            </span>
          )
        }
        actions={
          <Button
            type="button"
            onClick={() => setDialogOpen(true)}
            disabled={hasLive}
            className="gap-1.5"
            data-tour="scan-start"
          >
            {hasLive ? "Scanning…" : "Scan now"}
            {!hasLive ? (
              <Kbd className="h-4 min-w-4 border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground">
                N
              </Kbd>
            ) : null}
          </Button>
        }
      />
      <ErrorBanner message={error} />

      {rows.length === 0 ? (
        <EmptyState
          className="min-h-[280px]"
          icon={<Radar className="size-5" />}
          title="No scans yet"
          description="Run your first scan to pull matching jobs from your companies, career pages and job boards."
          action={
            <Button type="button" onClick={() => setDialogOpen(true)} className="gap-1.5">
              Start a scan
              <Kbd className="h-4 min-w-4 border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground">
                N
              </Kbd>
            </Button>
          }
        />
      ) : (
        <div className="console-panel">
          <table className="w-full table-fixed border-collapse text-xs">
            <colgroup>
              <col className="w-[28%]" />
              <col className="w-[16%]" />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
              <col className="w-[14%]" />
            </colgroup>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  When
                </th>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Status
                </th>
                <th className="px-2.5 py-1.5 text-right text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Companies
                </th>
                <th className="px-2.5 py-1.5 text-right text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Found
                </th>
                <th className="px-2.5 py-1.5 text-right text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Added
                </th>
                <th className="px-2.5 py-1.5 text-right text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Errors
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((run) => {
                const key = scanRunKey(run);
                const live = isLiveScanRun(run);
                return (
                  <tr
                    key={key}
                    role="link"
                    tabIndex={0}
                    onClick={() => onOpenRun(key)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onOpenRun(key);
                      }
                    }}
                    className={cn(
                      "cursor-pointer transition-colors hover:bg-muted/30",
                      live && "row-selected",
                    )}
                  >
                    <td className="overflow-hidden px-2.5 py-1.5">
                      <div className="truncate text-[13px] font-medium">
                        {formatScanWhen(run.timestamp)}
                      </div>
                    </td>
                    <td className="overflow-hidden px-2.5 py-1.5 capitalize text-muted-foreground">
                      {live ? (
                        <span className="text-foreground">Running</span>
                      ) : (
                        run.status || "—"
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-[11px] tabular-nums">
                      {formatNum(run.companies ?? run.scanned)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-[11px] tabular-nums">
                      {formatNum(live && run.found == null ? 0 : run.found)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-[11px] tabular-nums">
                      {formatNum(
                        live && scanAdded(run) == null ? 0 : scanAdded(run),
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-mono text-[11px] tabular-nums">
                      {formatNum(run.errors)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" showCloseButton>
          <DialogHeader>
            <DialogTitle>Scan now</DialogTitle>
          </DialogHeader>
          <form id="scan-now-form" onSubmit={onSubmit} className="space-y-4">
            <ScanParamsFields value={params} onChange={setParams} idPrefix="scan-now" />
            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={hasLive} className="gap-1.5">
                Start scan
                <Kbd className="h-4 border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground">
                  ⌘⏎
                </Kbd>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
