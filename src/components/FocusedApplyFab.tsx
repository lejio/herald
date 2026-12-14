import { Play } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Eye-catching FAB stacked above the Assistant button.
 * Starts Focused Apply over the Filtered queue.
 */
export function FocusedApplyFab({
  count,
  disabled,
  onClick,
  className,
}: {
  count: number;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}) {
  if (count <= 0) return null;

  return (
    <button
      type="button"
      data-testid="focused-apply-fab"
      data-tour="focused-apply-fab"
      onClick={onClick}
      disabled={disabled}
      aria-label={`Focused Apply (${count})`}
      title={`Focused Apply (${count}) · F in Pipeline`}
      className={cn(
        "fixed right-5 bottom-[5.25rem] z-50 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_10px_30px_-8px_var(--glow)] outline-none transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95 disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
    >
      <Play className="size-5 fill-current" aria-hidden />
      <span className="absolute -top-0.5 -right-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-background px-1 text-[10px] font-semibold text-foreground tabular-nums shadow-sm ring-1 ring-border">
        {count > 99 ? "99+" : count}
      </span>
    </button>
  );
}
