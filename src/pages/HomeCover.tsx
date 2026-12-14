import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Compass,
  FileText,
  Globe2,
  KanbanSquare,
  Sparkles,
  User,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { fetchQuote, type Quote } from "@/lib/quotes";

export type HomeQuickLink =
  | "pipeline"
  | "discover"
  | "sources"
  | "cvs"
  | "profile";

const QUICK_LINKS: {
  id: HomeQuickLink;
  label: string;
  icon: typeof Compass;
}[] = [
  { id: "pipeline", label: "Pipeline", icon: KanbanSquare },
  { id: "discover", label: "Discover", icon: Compass },
  { id: "sources", label: "Sources", icon: Globe2 },
  { id: "cvs", label: "CVs", icon: FileText },
  { id: "profile", label: "Profile", icon: User },
];

function useClock(active: boolean) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [active]);
  return now;
}

function formatTime(d: Date) {
  return d.toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(d: Date) {
  return d.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

/**
 * Full-screen cover: clock, quote, Focused Apply (Filtered queue), and quick links.
 * Sits above the live page so idle return keeps prior UI state.
 */
export function HomeCover({
  visible,
  readyCount,
  displayName,
  onDismiss,
  onStartApplying,
  onNavigate,
}: {
  visible: boolean;
  /** Jobs in Filtered (ready) — the Focused Apply queue. */
  readyCount: number;
  displayName: string;
  onDismiss: () => void;
  onStartApplying: () => void;
  onNavigate: (target: HomeQuickLink) => void;
}) {
  const now = useClock(visible);
  const [quote, setQuote] = useState<Quote | null>(null);

  useEffect(() => {
    if (!visible) return;
    const ac = new AbortController();
    setQuote(null);
    void fetchQuote(ac.signal).then((q) => {
      if (!ac.signal.aborted) setQuote(q);
    });
    return () => ac.abort();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onDismiss();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, onDismiss]);

  const greeting = displayName
    ? `Welcome back, ${displayName.split(/\s+/)[0]}`
    : "Herald";

  return (
    <AnimatePresence>
      {visible ? (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Home"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
          className="fixed inset-0 z-50 flex flex-col bg-white text-neutral-950 dark:bg-neutral-950 dark:text-neutral-50"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) onDismiss();
          }}
        >
          <div
            className="relative flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-16"
            onPointerDown={(e) => {
              if (e.target === e.currentTarget) onDismiss();
            }}
          >
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, delay: 0.05, ease: "easeOut" }}
              className="flex w-full max-w-2xl flex-col items-center text-center"
            >
              <p className="mb-3 flex items-center gap-2 text-xs font-medium tracking-[0.2em] text-muted-foreground uppercase">
                <Sparkles className="size-3.5" />
                {greeting}
              </p>

              <time
                dateTime={now.toISOString()}
                className="font-semibold tracking-tight text-foreground tabular-nums"
                style={{ fontSize: "clamp(3.5rem, 12vw, 7rem)", lineHeight: 1 }}
              >
                {formatTime(now)}
              </time>
              <p className="mt-3 text-base text-muted-foreground sm:text-lg">
                {formatDate(now)}
              </p>

              <AnimatePresence mode="wait">
                {quote ? (
                  <motion.blockquote
                    key={quote.text}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.4 }}
                    className="mt-10 max-w-lg"
                  >
                    <p className="text-balance text-base text-foreground/85 italic sm:text-lg">
                      “{quote.text}”
                    </p>
                    <footer className="mt-2 text-sm text-muted-foreground">
                      — {quote.author}
                    </footer>
                  </motion.blockquote>
                ) : (
                  <div className="mt-10 h-16" aria-hidden />
                )}
              </AnimatePresence>

              <div
                className="mt-12 flex flex-col items-center gap-4"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {readyCount > 0 ? (
                  <Button size="lg" onClick={onStartApplying} className="min-w-[14rem]">
                    Focused Apply
                    <span className="ml-1 rounded-md bg-primary-foreground/15 px-2 py-0.5 text-sm font-semibold tabular-nums">
                      {readyCount}
                    </span>
                  </Button>
                ) : (
                  <div className="flex flex-col items-center gap-2">
                    <p className="text-sm text-muted-foreground">
                      Nothing in Filtered yet
                    </p>
                    <Button
                      size="lg"
                      variant="outline"
                      onClick={() => onNavigate("pipeline")}
                    >
                      Open pipeline
                    </Button>
                  </div>
                )}

                <nav
                  aria-label="Quick links"
                  className="mt-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-2"
                >
                  {QUICK_LINKS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onNavigate(id)}
                      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
                    >
                      <Icon className="size-3.5 opacity-70" />
                      {label}
                    </button>
                  ))}
                </nav>

                <button
                  type="button"
                  onClick={onDismiss}
                  className="mt-6 text-xs text-muted-foreground/70 transition-colors hover:text-muted-foreground"
                >
                  Press Esc or click to continue
                </button>
              </div>
            </motion.div>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
