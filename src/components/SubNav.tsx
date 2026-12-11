import { cn } from "@/lib/utils";
import { Kbd } from "@/components/Kbd";

export function SubNav({
  items,
  activeId,
  onSelect,
}: {
  items: { id: string; label: string; badge?: number; kbd?: string }[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <nav
      className="mb-3 flex flex-wrap items-center gap-0.5 border-b border-border pb-1.5"
      aria-label="Section"
    >
      {items.map((item) => {
        const active = activeId === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors",
              active
                ? "bg-muted text-foreground"
                : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
            )}
          >
            <span>{item.label}</span>
            {item.badge != null && item.badge > 0 ? (
              <span
                className={cn(
                  "font-mono text-[10px] tabular-nums",
                  active ? "text-foreground/70" : "text-muted-foreground",
                )}
              >
                {item.badge}
              </span>
            ) : null}
            {item.kbd ? (
              <Kbd className="ml-0.5 hidden h-4 min-w-4 sm:inline-flex">{item.kbd}</Kbd>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
