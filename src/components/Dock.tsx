import { motion, AnimatePresence } from "motion/react";
import {
  Compass,
  FileText,
  KanbanSquare,
  Search,
  Settings2,
  SlidersHorizontal,
  Globe2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatChord } from "@/lib/shortcuts";
import type { SectionId } from "@/lib/routing";

export type DockItem = {
  id: Exclude<SectionId, "home" | "apply" | "profile" | "settings">;
  label: string;
  icon: typeof Compass;
  badge?: number;
  tour: string;
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

/**
 * Floating bottom dock. The only persistent chrome in the app; it slides away
 * in Apply mode so the page being filled gets the whole window.
 */
export function Dock({
  visible,
  active,
  inboxCount,
  displayName,
  onGo,
  onPalette,
}: {
  visible: boolean;
  active: SectionId;
  inboxCount: number;
  displayName: string;
  onGo: (target: "pipeline" | "discover" | "sources" | "preferences" | "cvs" | "profile" | "settings") => void;
  onPalette: () => void;
}) {
  const items: DockItem[] = [
    { id: "pipeline", label: "Pipeline", icon: KanbanSquare, badge: inboxCount, tour: "dock-pipeline" },
    { id: "discover", label: "Discover", icon: Compass, tour: "dock-discover" },
    { id: "sources", label: "Sources", icon: Globe2, tour: "dock-sources" },
    { id: "preferences", label: "Preferences", icon: SlidersHorizontal, tour: "dock-preferences" },
    { id: "cvs", label: "CVs", icon: FileText, tour: "dock-cvs" },
  ];
  const mod = formatChord({ key: "k", meta: true }).join("");
  const name = initials(displayName);

  return (
    <AnimatePresence>
      {visible ? (
        <motion.nav
          aria-label="Primary"
          data-tour="dock"
          initial={{ y: 80, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 80, opacity: 0 }}
          transition={{ type: "spring", stiffness: 380, damping: 34 }}
          className="pointer-events-none fixed inset-x-0 bottom-4 z-40 flex justify-center px-3"
        >
          <div className="glass pointer-events-auto flex items-center gap-0.5 rounded-full border border-border p-1.5 shadow-[0_12px_40px_-12px_oklch(0_0_0/0.45)]">
            {items.map((item) => {
              const isActive = active === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-tour={item.tour}
                  aria-label={item.label}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => onGo(item.id)}
                  className={cn(
                    "relative flex items-center gap-2 rounded-full px-3.5 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                    isActive
                      ? "text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {isActive ? (
                    <motion.span
                      layoutId="dock-active"
                      className="absolute inset-0 rounded-full bg-primary shadow-[0_4px_16px_-4px_var(--glow)]"
                      transition={{ type: "spring", stiffness: 500, damping: 38 }}
                    />
                  ) : null}
                  <span className="relative z-10 flex items-center gap-2">
                    <Icon className="size-[18px]" />
                    <span className={cn(isActive ? "inline" : "hidden md:inline")}>
                      {item.label}
                    </span>
                    {item.badge ? (
                      <span
                        className={cn(
                          "rounded-full px-1.5 font-mono text-[10px] tabular-nums",
                          isActive
                            ? "bg-primary-foreground/20"
                            : "bg-primary/12 text-primary",
                        )}
                      >
                        {item.badge > 99 ? "99+" : item.badge}
                      </span>
                    ) : null}
                  </span>
                </button>
              );
            })}

            <span className="mx-1.5 h-6 w-px bg-border" aria-hidden />

            <button
              type="button"
              data-tour="dock-palette"
              onClick={onPalette}
              title={`Search and commands (${mod})`}
              aria-label="Open command palette"
              className="flex size-10 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              <Search className="size-[18px]" />
            </button>
            <button
              type="button"
              data-tour="dock-profile"
              onClick={() => onGo("profile")}
              title="Profile"
              aria-label="Profile"
              aria-current={active === "profile" ? "page" : undefined}
              className={cn(
                "flex size-10 items-center justify-center rounded-full text-xs font-semibold outline-none transition-all focus-visible:ring-2 focus-visible:ring-ring/60",
                active === "profile"
                  ? "bg-primary text-primary-foreground shadow-[0_4px_16px_-4px_var(--glow)]"
                  : "bg-muted text-foreground hover:bg-accent",
              )}
            >
              {name || "·"}
            </button>
            <button
              type="button"
              data-tour="dock-settings"
              onClick={() => onGo("settings")}
              title="Settings"
              aria-label="Settings"
              aria-current={active === "settings" ? "page" : undefined}
              className={cn(
                "flex size-10 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                active === "settings"
                  ? "bg-primary text-primary-foreground shadow-[0_4px_16px_-4px_var(--glow)]"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Settings2 className="size-[18px]" />
            </button>
          </div>
        </motion.nav>
      ) : null}
    </AnimatePresence>
  );
}
