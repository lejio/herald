import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Circle,
  Loader2,
  OctagonX,
  SkipForward,
} from "lucide-react";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  parseScanProgress,
  type AtsSourceProgress,
  type ScanProgressEvent,
} from "@/lib/scan-progress";
import { cn } from "@/lib/utils";

type LogRow = { stream: string; line: string };

function statusGlyph(status: AtsSourceProgress["status"]) {
  switch (status) {
    case "active":
      return <Loader2 className="size-3.5 animate-spin text-foreground" />;
    case "done":
      return <Check className="size-3.5 text-foreground" />;
    case "noisy":
      return <AlertTriangle className="size-3.5 text-muted-foreground" />;
    case "aborted":
      return <OctagonX className="size-3.5 text-destructive" />;
    case "skipped":
      return <SkipForward className="size-3.5 text-muted-foreground" />;
    default:
      return <Circle className="size-3 text-muted-foreground/50" />;
  }
}

function statusLabel(status: AtsSourceProgress["status"]) {
  switch (status) {
    case "active":
      return "Scanning";
    case "done":
      return "Done";
    case "noisy":
      return "Done · noisy";
    case "aborted":
      return "Aborted";
    case "skipped":
      return "Skipped";
    default:
      return "Queued";
  }
}

function SourceRow({ source }: { source: AtsSourceProgress }) {
  const total = source.companies ?? 0;
  const pct =
    total > 0
      ? Math.min(100, Math.round((source.scanned / total) * 100))
      : source.status === "done" ||
          source.status === "noisy" ||
          source.status === "aborted" ||
          source.status === "skipped"
        ? 100
        : 0;

  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-1 py-1.5",
        source.status === "queued" && "opacity-55",
        source.status === "active" && "bg-muted/20",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {statusGlyph(source.status)}
        <span className="truncate text-sm font-medium">{source.ats}</span>
        <span className="shrink-0 text-[11px] text-muted-foreground">
          {statusLabel(source.status)}
        </span>
      </div>
      <div className="h-1 w-16 shrink-0 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full bg-foreground/70 transition-[width] duration-300",
            source.status === "aborted" && "bg-destructive/70",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-2.5 font-mono text-[11px] text-muted-foreground">
        {source.companies != null ? (
          <span>
            {source.scanned}/{source.companies}
          </span>
        ) : null}
        <span>
          {source.matches} match{source.matches === 1 ? "" : "es"}
        </span>
        {source.unreachable != null ? (
          <span>{source.unreachable} unreachable</span>
        ) : null}
        {source.retired != null && source.retired > 0 ? (
          <span>{source.retired} retired</span>
        ) : null}
        {source.warnings.length > 0 ? (
          <span className="text-destructive">
            {source.warnings.length} warn
            {source.warnings.length === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function TimelineItem({ event }: { event: ScanProgressEvent }) {
  return (
    <div className="relative flex gap-3 pb-3 last:pb-0">
      <div className="flex w-3 flex-col items-center">
        <span
          className={cn(
            "mt-1 size-2 shrink-0 rounded-full bg-muted-foreground/40",
            (event.kind === "ats_start" || event.kind === "progress") &&
              "bg-foreground",
            event.kind === "breaker" && "bg-destructive",
            (event.kind === "ats_done" || event.kind === "complete") &&
              "bg-foreground/70",
            event.kind === "warning" && "bg-muted-foreground",
          )}
        />
        <span className="mt-1 w-px flex-1 bg-border" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm">{event.label}</div>
        {event.detail ? (
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {event.detail}
          </p>
        ) : null}
        {event.metrics && Object.keys(event.metrics).length > 0 ? (
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            {Object.entries(event.metrics)
              .map(([k, v]) => `${k} ${v}`)
              .join(" · ")}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ScanAtsProgress({
  logs,
  running,
  scanType,
  showRawLogDefault = false,
}: {
  logs: LogRow[];
  running: boolean;
  scanType?: string | null;
  showRawLogDefault?: boolean;
}) {
  const progress = useMemo(
    () => parseScanProgress(logs, scanType),
    [logs, scanType],
  );
  const [logOpen, setLogOpen] = useState(showRawLogDefault);
  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!running) return;
    requestAnimationFrame(() =>
      timelineEndRef.current?.scrollIntoView({ block: "nearest" }),
    );
  }, [progress.events.length, running]);

  useEffect(() => {
    if (!logOpen) return;
    requestAnimationFrame(() =>
      logEndRef.current?.scrollIntoView({ block: "end" }),
    );
  }, [logs, logOpen]);

  if (!progress.detected) {
    return (
      <section className="space-y-2">
        <h2 className="text-sm font-medium">Progress</h2>
        <div className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
          {running
            ? "Waiting for scanner progress…"
            : "No scanner progress in this session."}
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border px-3 py-3">
          <div className="text-[11px] tracking-wide text-muted-foreground">
            {progress.matchesLabel}
          </div>
          <div className="mt-1 font-mono text-lg">
            {progress.matches.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-border px-3 py-3">
          <div className="text-[11px] tracking-wide text-muted-foreground">
            {progress.scannedLabel}
          </div>
          <div className="mt-1 font-mono text-lg">
            {progress.companiesScanned.toLocaleString()}
          </div>
        </div>
        <div className="rounded-xl border border-border px-3 py-3">
          <div className="text-[11px] tracking-wide text-muted-foreground">
            {progress.activeLabel}
          </div>
          <div className="mt-1 truncate text-lg">
            {progress.activeAts || (progress.complete ? "Finished" : "—")}
          </div>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-medium">Progress</h2>
        <ScrollArea className="h-72 rounded-xl border border-border bg-card/40">
          <div className="p-3">
            {progress.sources.length > 0 ? (
              <div className="space-y-0.5 border-b border-border pb-3">
                {progress.sources.map((source) => (
                  <SourceRow key={source.ats} source={source} />
                ))}
              </div>
            ) : null}
            <div
              className={cn(
                "space-y-0",
                progress.sources.length > 0 && "pt-3",
              )}
            >
              {progress.events.length === 0 ? (
                <p className="text-sm text-muted-foreground">No events yet.</p>
              ) : (
                progress.events.map((event, i) => (
                  <TimelineItem key={`${event.kind}-${i}`} event={event} />
                ))
              )}
              <div ref={timelineEndRef} />
            </div>
          </div>
        </ScrollArea>
      </section>

      <section className="space-y-2">
        <button
          type="button"
          onClick={() => setLogOpen((v) => !v)}
          className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/30"
        >
          <span className="font-medium">Raw log</span>
          <span className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {logs.length.toLocaleString()} lines
            <ChevronDown
              className={cn(
                "size-4 transition-transform",
                logOpen && "rotate-180",
              )}
            />
          </span>
        </button>
        {logOpen ? (
          <ScrollArea className="h-64 rounded-xl border border-border bg-card/40">
            <div className="space-y-0.5 p-3 font-mono text-[11px] leading-relaxed">
              {logs.length === 0 ? (
                <p className="text-muted-foreground">No log lines.</p>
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
        ) : null}
      </section>
    </div>
  );
}
