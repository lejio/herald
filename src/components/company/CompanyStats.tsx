import type { ReactNode } from "react";
import type { CompanyDetail } from "@/api";
import { cn } from "@/lib/utils";
import {
  formatScore,
  formatShortDate,
  relativeDay,
  scoreTone,
  trackingUsage,
} from "@/lib/company";
import { UsageMeter } from "./primitives";

function Stat({
  label,
  value,
  unit,
  caption,
  valueClassName,
  children,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  caption?: ReactNode;
  valueClassName?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border bg-card/60 p-4 shadow-xs">
      <p className="truncate text-xs text-muted-foreground">{label}</p>
      <p className="flex items-baseline gap-1">
        <span
          className={cn(
            "text-2xl font-semibold tracking-tight tabular-nums",
            valueClassName,
          )}
        >
          {value}
        </span>
        {unit ? (
          <span className="text-sm text-muted-foreground tabular-nums">{unit}</span>
        ) : null}
      </p>
      {children}
      {caption ? (
        <p className="truncate text-xs text-muted-foreground">{caption}</p>
      ) : null}
    </div>
  );
}

const SCORE_TEXT = {
  high: "text-status-accepted",
  mid: "text-status-interview",
  low: "",
  none: "text-muted-foreground/60",
} as const;

export function CompanyStats({ company }: { company: CompanyDetail }) {
  const usage = trackingUsage(company);
  const { applied, interview, accepted, rejected } = company.counts;
  const breakdown = [
    applied && `${applied} applied`,
    interview && `${interview} interviewing`,
    accepted && `${accepted} accepted`,
    rejected && `${rejected} rejected`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat
        label="Open roles"
        value={company.counts.inbox}
        caption={
          company.counts.skip
            ? `${company.counts.skip} skipped`
            : "Waiting in your inbox"
        }
      />
      <Stat
        label="Applications"
        value={usage.lifetime.used}
        unit={`/ ${usage.lifetime.limit}`}
        valueClassName={usage.lifetime.ratio >= 1 ? "text-status-interview" : ""}
        caption={breakdown || "None submitted yet"}
      >
        <UsageMeter
          ratio={usage.lifetime.ratio}
          label="Lifetime applications used"
          className="my-1"
        />
      </Stat>
      <Stat
        label="Best fit"
        value={formatScore(company.bestScore)}
        unit={company.bestScore != null ? "/ 5" : undefined}
        valueClassName={SCORE_TEXT[scoreTone(company.bestScore)]}
        caption={
          company.bestScore != null
            ? "Top open role"
            : "No evaluated open roles"
        }
      />
      <Stat
        label="Last applied"
        value={formatShortDate(company.lastApplied)}
        caption={company.lastApplied ? relativeDay(company.lastApplied) : "No applications yet"}
      />
    </div>
  );
}
