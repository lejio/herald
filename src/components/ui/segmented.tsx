import { useId } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export type SegmentedItem<T extends string> = {
  id: T;
  label: string;
  icon?: React.ReactNode;
  badge?: number | string;
  disabled?: boolean;
};

/**
 * Animated pill switcher used for in-page sub-navigation (replaces tabs and
 * the old sidebar sub-nav). The active pill glides between items.
 */
export function Segmented<T extends string>({
  items,
  value,
  onChange,
  className,
  size = "md",
  ariaLabel = "Section",
  panelId,
}: {
  items: SegmentedItem<T>[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  size?: "sm" | "md";
  ariaLabel?: string;
  panelId?: string;
}) {
  const group = useId();
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-full border border-border bg-muted/60 p-0.5",
        className,
      )}
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            role="tab"
            id={panelId ? `${panelId}-${item.id}` : undefined}
            aria-controls={panelId}
            type="button"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative inline-flex shrink-0 items-center gap-1.5 rounded-full font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50",
              size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm",
              active
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {active ? (
              <motion.span
                layoutId={`seg-${group}`}
                className="absolute inset-0 rounded-full bg-card shadow-sm ring-1 ring-border"
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
              />
            ) : null}
            <span className="relative z-10 inline-flex items-center gap-1.5">
              {item.icon}
              {item.label}
              {item.badge != null && item.badge !== 0 && item.badge !== "" ? (
                <span className="rounded-full bg-primary/12 px-1.5 font-mono text-[10px] tabular-nums text-primary">
                  {item.badge}
                </span>
              ) : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}
