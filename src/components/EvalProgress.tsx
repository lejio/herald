import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Circle, Loader2, OctagonX } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  EVAL_PHASES,
  phaseIndex,
  phaseLabel,
  phaseProgress,
  type EvalPhase,
  type EvalTimelineEvent,
} from "@/lib/eval-progress";
import type { EvalLogLine, EvalSession } from "@/lib/eval-session";

function StepGlyph({
  stepPhase,
  currentPhase,
  failed,
}: {
  stepPhase: (typeof EVAL_PHASES)[number];
  currentPhase: EvalPhase;
  failed: boolean;
}) {
  const currentIdx = phaseIndex(currentPhase);
  const stepIdx = phaseIndex(stepPhase);
  if (failed && stepIdx === currentIdx) {
    return <OctagonX className="size-3.5 text-destructive" />;
  }
  if (currentPhase === "done" || stepIdx < currentIdx) {
    return <Check className="size-3.5 text-foreground" />;
  }
  if (stepIdx === currentIdx) {
    return <Loader2 className="size-3.5 animate-spin text-foreground" />;
  }
  return <Circle className="size-3 text-muted-foreground/50" />;
}

function TimelineItem({ event }: { event: EvalTimelineEvent }) {
  return (
    <div className="relative flex gap-3 pb-2.5 last:pb-0">
      <div className="flex w-3 flex-col items-center">
        <span
          className={cn(
            "mt-1 size-2 shrink-0 rounded-full bg-muted-foreground/40",
            event.kind === "phase" && "bg-foreground",
            event.kind === "result" && "bg-foreground/70",
            event.kind === "error" && "bg-destructive",
            event.kind === "info" && "bg-muted-foreground",
          )}
        />
        <span className="mt-1 w-px flex-1 bg-border" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] leading-snug">{event.label}</div>
        {event.detail ? (
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {event.detail}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function RawLog({ log }: { log: EvalLogLine[] }) {
  const endRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    requestAnimationFrame(() =>
      endRef.current?.scrollIntoView({ block: "end" }),
    );
  }, [log.length]);

  return (
    <pre className="max-h-36 overflow-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap">
      {log.map((row, i) => (
        <span
          key={`${row.ts ?? i}-${i}`}
          className={cn(row.stream === "stderr" && "text-destructive/90")}
        >
          {row.line}
          {"\n"}
        </span>
      ))}
      <div ref={endRef} />
    </pre>
  );
}

export function EvalProgress({
  session,
  compact = false,
}: {
  session: EvalSession;
  compact?: boolean;
}) {
  const [logOpen, setLogOpen] = useState(false);
  const timelineEndRef = useRef<HTMLDivElement | null>(null);
  const running = session.status === "running";
  const failed = session.status === "error" || session.phase === "error";
  const pct = phaseProgress(session.phase);
  const activeIdx = phaseIndex(session.phase);

  useEffect(() => {
    if (!running) return;
    requestAnimationFrame(() =>
      timelineEndRef.current?.scrollIntoView({ block: "nearest" }),
    );
  }, [session.events.length, running]);

  return (
    <div className="space-y-2.5" data-testid="eval-progress">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-medium">
          {running
            ? "Evaluating…"
            : failed
              ? "Evaluation failed"
              : "Evaluation progress"}
        </h3>
        <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
          {pct}%
        </span>
      </div>

      <div className="h-1 overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-full rounded-full bg-foreground/70 transition-[width] duration-300",
            failed && "bg-destructive/70",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>

      {!compact ? (
        <ol className="flex flex-wrap gap-x-3 gap-y-1" aria-label="Evaluation steps">
          {EVAL_PHASES.filter((p) => p !== "done").map((step) => {
            const stepIdx = phaseIndex(step);
            const active = stepIdx === activeIdx && running;
            const done =
              session.phase === "done" ||
              (activeIdx >= 0 && stepIdx < activeIdx);
            return (
              <li
                key={step}
                className={cn(
                  "flex items-center gap-1.5 text-[11px] text-muted-foreground",
                  (active || done) && "text-foreground",
                )}
              >
                <StepGlyph
                  stepPhase={step}
                  currentPhase={session.phase}
                  failed={failed}
                />
                <span>{phaseLabel(step)}</span>
              </li>
            );
          })}
        </ol>
      ) : null}

      <div
        className={cn(
          "space-y-0 rounded-md border border-border bg-card/40 p-2.5",
          compact ? "max-h-40 overflow-y-auto" : "max-h-52 overflow-y-auto",
        )}
      >
        {session.events.length === 0 ? (
          <p className="text-[12px] text-muted-foreground">Waiting…</p>
        ) : (
          session.events.map((event) => (
            <TimelineItem key={event.id} event={event} />
          ))
        )}
        <div ref={timelineEndRef} />
      </div>

      {session.error ? (
        <p className="text-[11px] text-destructive" role="alert">
          {session.error}
        </p>
      ) : null}

      {session.log.length > 0 ? (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setLogOpen((v) => !v)}
            className="flex w-full items-center justify-between rounded-md border border-border px-2.5 py-1.5 text-left text-[11px] transition-colors hover:bg-muted/30"
          >
            <span className="font-medium">Raw log</span>
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {session.log.length} lines
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform",
                  logOpen && "rotate-180",
                )}
              />
            </span>
          </button>
          {logOpen ? <RawLog log={session.log} /> : null}
        </div>
      ) : null}
    </div>
  );
}
