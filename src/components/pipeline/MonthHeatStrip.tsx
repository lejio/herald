import { useMemo } from "react";
import { applicationMonths } from "@/lib/pipeline-groups";
import { cn } from "@/lib/utils";

const LEVEL_CLASS = [
  "bg-muted border-border",
  "bg-status-applied/30 border-status-applied/45",
  "bg-status-applied/65 border-status-applied",
  "bg-status-applied border-status-applied",
] as const;

export function MonthHeatStrip({
  appliedAts,
  undatedApplied = 0,
  companyName,
  today,
  className,
}: {
  appliedAts: (string | null | undefined)[];
  undatedApplied?: number;
  companyName: string;
  today?: string;
  className?: string;
}) {
  const months = useMemo(
    () => applicationMonths(appliedAts, today),
    [appliedAts, today],
  );
  const total = months.reduce((n, m) => n + m.count, 0);

  return (
    <div className={cn("w-full min-w-0", className)}>
      <div
        role="group"
        aria-label={`${companyName} application activity, last 12 calendar months: ${total} dated`}
        className="flex gap-px py-0.5"
      >
        {months.map((m) => {
          const level = Math.min(3, m.count) as 0 | 1 | 2 | 3;
          const tip = `${m.label} · ${m.count} application${m.count === 1 ? "" : "s"}`;
          return (
            <span
              key={m.key}
              title={tip}
              tabIndex={0}
              role="img"
              aria-label={tip}
              className={cn(
                "inline-block h-3.5 min-w-0 flex-1 rounded-[2px] border",
                LEVEL_CLASS[level],
              )}
            />
          );
        })}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[9px] text-muted-foreground tabular-nums">
        <span className="truncate">{months[0]?.key}</span>
        <span className="truncate">{months[months.length - 1]?.key}</span>
      </div>
      {undatedApplied > 0 ? (
        <span className="mt-1 block truncate text-[10px] text-muted-foreground">
          +{undatedApplied} undated
        </span>
      ) : null}
    </div>
  );
}
