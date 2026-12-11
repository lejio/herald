import { useEffect, useMemo, useRef, useState } from "react";
import { api, type ScanFoundOffer, type ScanRun } from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Kbd } from "@/components/Kbd";
import { ScanAtsProgress } from "@/components/ScanAtsProgress";
import { ScanFoundJobs } from "@/components/ScanFoundJobs";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  isStructuredScanType,
  parseScanProgress,
} from "@/lib/scan-progress";
import {
  formatNum,
  formatScanWhen,
  scanAdded,
} from "@/lib/scan-run";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { ShortcutDef } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

type LogRow = { stream: string; line: string };

export function ScanDetailPage({
  runId,
  running,
  logs,
  offers = [],
  receipt,
  liveError,
  scanType,
  onBack,
  onStop,
  onGoInbox,
  onOffersChange,
  onInboxCountChange,
}: {
  runId: string;
  running: boolean;
  logs: LogRow[];
  offers?: ScanFoundOffer[];
  receipt: Record<string, unknown> | null;
  liveError: string | null;
  scanType?: string | null;
  onBack: () => void;
  onStop: () => void;
  onGoInbox?: () => void;
  onOffersChange?: (offers: ScanFoundOffer[]) => void;
  onInboxCountChange?: (count: number) => void;
}) {
  const isActive = runId === "active";
  const [run, setRun] = useState<ScanRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const historicalLogs = useMemo(() => {
    if (!run || !Array.isArray(run.logs)) return [] as LogRow[];
    return run.logs.filter(
      (row): row is LogRow =>
        Boolean(row) && typeof row.line === "string",
    );
  }, [run]);

  const progressLogs = isActive ? logs : historicalLogs;
  const effectiveScanType = isActive
    ? scanType
    : (run?.scanType as string | undefined) || scanType;
  const scanProgress = useMemo(
    () => parseScanProgress(progressLogs, effectiveScanType),
    [progressLogs, effectiveScanType],
  );
  const showAtsProgress =
    isStructuredScanType(effectiveScanType) || scanProgress.detected;

  useEffect(() => {
    if (isActive) {
      setRun(null);
      setError(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await api.scanRun(runId);
        if (!cancelled) setRun(res.run);
        return;
      } catch {
        /* fall back to history list for older bridges */
      }
      try {
        const history = await api.scanHistory(100);
        const match = (history.runs || []).find(
          (row) => String(row.id) === runId || row.timestamp === runId,
        );
        if (!cancelled) {
          if (match) setRun(match);
          else setError("Scan run not found");
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : String(e));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [runId, isActive]);

  useEffect(() => {
    if (!isActive || showAtsProgress) return;
    requestAnimationFrame(() =>
      logEndRef.current?.scrollIntoView({ block: "end" }),
    );
  }, [logs, isActive, showAtsProgress]);

  const detailShortcuts: ShortcutDef[] = useMemo(
    () => [
      {
        id: "scan-back",
        label: "Back to history",
        group: "Scan",
        keys: [{ key: "Escape" }],
        run: onBack,
      },
      {
        id: "scan-stop",
        label: "Stop scan",
        group: "Scan",
        keys: [{ key: "s", shift: true }],
        when: () => isActive && running,
        run: onStop,
      },
      {
        id: "scan-inbox",
        label: "Open inbox",
        group: "Scan",
        keys: [{ key: "o" }],
        when: () => Boolean(onGoInbox),
        run: () => onGoInbox?.(),
      },
    ],
    [isActive, running, onBack, onStop, onGoInbox],
  );
  useShortcuts(detailShortcuts);

  const showLiveLog = isActive && !showAtsProgress;
  const showHistoricalProgress =
    !isActive && showAtsProgress && progressLogs.length > 0;

  const receiptBits = receipt
    ? [
        ["Scanned", receipt.scanned ?? receipt.companiesScanned],
        ["Found", receipt.found ?? receipt.postingsKept],
        ["Filtered", receipt.filtered],
        ["Duplicates", receipt.duplicates],
        ["Added", receipt.added],
        [
          "Liveness",
          receipt.livenessChecked != null
            ? `${receipt.livenessPassed}/${receipt.livenessChecked}`
            : null,
        ],
      ]
        .filter(([, v]) => v != null)
        .map(([label, value]) => `${label} ${value}`)
        .join(" · ")
    : "";

  const title = isActive
    ? running
      ? "Scan in progress"
      : "Active scan"
    : formatScanWhen(run?.timestamp);

  const description = isActive
    ? running
      ? showAtsProgress
        ? "Live progress from the scanner."
        : "Streaming live output from the scanner."
      : receiptBits || "Latest scan session on this machine."
    : run?.status
      ? `Status · ${run.status}`
      : "Scan run details";

  const stats: { label: string; value: string }[] = isActive
    ? []
    : [
        { label: "Companies", value: formatNum(run?.companies ?? run?.scanned) },
        { label: "Boards", value: formatNum(run?.boards) },
        { label: "Found", value: formatNum(run?.found) },
        { label: "Added", value: formatNum(run ? scanAdded(run) : null) },
        { label: "Duplicates", value: formatNum(run?.dupes) },
        { label: "Errors", value: formatNum(run?.errors) },
      ];

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        meta={
          isActive && running ? (
            <span className="font-mono text-[10px] text-status-live">live</span>
          ) : null
        }
        actions={
          <div className="flex items-center gap-1.5">
            {isActive && running ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={onStop}
                className="gap-1.5"
              >
                Stop
                <Kbd className="h-4 border-destructive/30 bg-destructive/10">
                  ⇧S
                </Kbd>
              </Button>
            ) : null}
            {onGoInbox ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onGoInbox}
                className="gap-1.5"
              >
                Inbox
                <Kbd className="h-4 min-w-4">O</Kbd>
              </Button>
            ) : null}
            <Button type="button" variant="ghost" size="sm" onClick={onBack}>
              History
              <Kbd className="ml-1 h-4">Esc</Kbd>
            </Button>
          </div>
        }
      />
      <ErrorBanner message={liveError || error} />

      {!isActive && run ? (
        <section className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-lg border border-border px-2.5 py-2"
            >
              <div className="text-[10px] tracking-wide text-muted-foreground uppercase">
                {stat.label}
              </div>
              <div className="mt-0.5 font-mono text-sm tabular-nums">
                {stat.value}
              </div>
            </div>
          ))}
        </section>
      ) : null}

      {!isActive && run?.raw ? (
        <section className="mb-3 space-y-1.5">
          <h2 className="text-xs font-medium">Raw receipt</h2>
          <pre className="console-panel overflow-x-auto p-2.5 font-mono text-[10px] leading-relaxed text-muted-foreground whitespace-pre-wrap break-all">
            {String(run.raw)}
          </pre>
        </section>
      ) : null}

      {isActive && receiptBits ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5 text-xs">
          <p className="text-muted-foreground">
            <span className="text-foreground">Receipt</span> · {receiptBits}
          </p>
        </div>
      ) : null}

      <div
        className={cn(
          "grid gap-3",
          isActive && (showAtsProgress || showLiveLog)
            ? "xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
            : "",
        )}
      >
        {isActive ? (
          <div>
            <ScanFoundJobs
              offers={offers}
              running={running}
              onGoInbox={onGoInbox}
              onOfferAdded={(offer, inboxCount) => {
                onOffersChange?.(
                  offers.map((row) =>
                    row.url === offer.url ? { ...row, inInbox: true } : row,
                  ),
                );
                if (typeof inboxCount === "number") {
                  onInboxCountChange?.(inboxCount);
                }
              }}
            />
          </div>
        ) : null}

        <div className="space-y-3">
          {(isActive && showAtsProgress) || showHistoricalProgress ? (
            <ScanAtsProgress
              logs={progressLogs}
              running={isActive && running}
              scanType={effectiveScanType}
              showRawLogDefault={!isActive}
            />
          ) : null}

          {showLiveLog ? (
            <section className="space-y-1.5">
              <h2 className="text-xs font-medium">Live log</h2>
              <ScrollArea className="console-panel h-72">
                <div className="space-y-0.5 p-2.5 font-mono text-[10px] leading-relaxed">
                  {logs.length === 0 ? (
                    <p className="text-muted-foreground">
                      {running
                        ? "Waiting for scanner output…"
                        : "No log lines for this session."}
                    </p>
                  ) : (
                    logs.map((row, i) => (
                      <div
                        key={i}
                        className={cn(
                          "whitespace-pre-wrap break-all",
                          row.stream === "stderr" && "text-destructive",
                        )}
                      >
                        {row.line}
                      </div>
                    ))
                  )}
                  <div ref={logEndRef} />
                </div>
              </ScrollArea>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}
