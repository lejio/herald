import type { ReactNode } from "react";
import type { JobStatus } from "@/api";
import { cn } from "@/lib/utils";
import {
  formatScore,
  scoreTone,
  STATUS_STYLES,
  type ScoreTone,
} from "@/lib/company";

/** Bordered surface used for every block on the company pages. */
export function Panel({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "min-w-0 rounded-xl border border-border bg-card/60 shadow-xs",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function PanelHeader({
  title,
  description,
  actions,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-4",
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {description ? (
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-1 px-6 py-10 text-center",
        className,
      )}
    >
      <p className="text-sm font-medium">{title}</p>
      {description ? (
        <p className="max-w-sm text-xs text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  );
}

/** Progress toward a cap. Turns amber once the cap is reached. */
export function UsageMeter({
  ratio,
  label,
  className,
}: {
  ratio: number;
  label: string;
  className?: string;
}) {
  const full = ratio >= 1;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(ratio * 100)}
      className={cn("h-1.5 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-300",
          full ? "bg-status-interview" : "bg-status-applied",
        )}
        style={{ width: `${Math.max(ratio > 0 ? 6 : 0, ratio * 100)}%` }}
      />
    </div>
  );
}

const SCORE_TONES: Record<ScoreTone, string> = {
  high: "bg-status-accepted/12 text-status-accepted",
  mid: "bg-status-interview/12 text-status-interview",
  low: "bg-muted text-muted-foreground",
  none: "text-muted-foreground/60",
};

export function ScoreBadge({
  score,
  className,
}: {
  score?: number | null;
  className?: string;
}) {
  const tone = scoreTone(score);
  return (
    <span
      title={
        tone === "none" ? "Not evaluated yet" : `Fit score ${formatScore(score)} / 5`
      }
      className={cn(
        "inline-flex h-6 min-w-10 items-center justify-center rounded-md px-1.5 text-xs font-semibold tabular-nums",
        SCORE_TONES[tone],
        className,
      )}
    >
      {formatScore(score)}
    </span>
  );
}

export function StatusBadge({
  status,
  className,
}: {
  status: JobStatus;
  className?: string;
}) {
  const s = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center gap-1.5 rounded-full px-2 text-[11px] font-medium whitespace-nowrap",
        s.badge,
        className,
      )}
    >
      <span className={cn("size-1.5 rounded-full", s.dot)} />
      {s.label}
    </span>
  );
}

/** Small neutral / colored pill used for company state (Following, At cap…). */
export function Pill({
  tone = "neutral",
  children,
  className,
}: {
  tone?: "neutral" | "warn" | "danger" | "good";
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    neutral: "bg-muted text-muted-foreground",
    good: "bg-status-applied/12 text-status-applied",
    warn: "bg-status-interview/14 text-status-interview",
    danger: "bg-destructive/12 text-destructive",
  } as const;
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
