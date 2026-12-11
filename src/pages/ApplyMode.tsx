import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft,
  Check,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { api, type InboxJob, type UserProfile } from "@/api";
import { ApplyRail } from "@/components/apply/ApplyRail";
import { BridgeStage } from "@/components/apply/BridgeStage";
import { useApplySession } from "@/components/apply/useApplySession";
import { CompanyLogo } from "@/components/CompanyLogo";
import { useCvs } from "@/components/profile/CvLibrary";
import { Button } from "@/components/ui/button";
import { isTauriApp } from "@/lib/native-apply";
import { useTours } from "@/lib/tours";
import { cn } from "@/lib/utils";

const RAIL_WIDTH_KEY = "px.applyRailWidth";
const RAIL_COLLAPSED_KEY = "px.applyRailCollapsed";
const RAIL_MIN = 320;
const RAIL_MAX = 620;
const RAIL_DEFAULT = 390;
/** Keep at least this much room for the page itself. */
const STAGE_MIN = 420;

function readRailWidth(): number {
  try {
    const n = Number(localStorage.getItem(RAIL_WIDTH_KEY));
    if (Number.isFinite(n) && n >= RAIL_MIN && n <= RAIL_MAX) return n;
  } catch {
    /* storage unavailable */
  }
  return RAIL_DEFAULT;
}

function readCollapsed(): boolean {
  try {
    return localStorage.getItem(RAIL_COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

const STEPS = ["Open", "Fill", "Review", "Submit"] as const;

function Stepper({ active }: { active: number }) {
  return (
    <ol className="hidden items-center gap-1 md:flex" aria-label="Progress">
      {STEPS.map((label, i) => (
        <li key={label} className="flex items-center gap-1">
          <span
            className={cn(
              "flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors",
              i === active && "bg-accent text-accent-foreground",
              i < active && "text-foreground",
              i > active && "text-muted-foreground",
            )}
            aria-current={i === active ? "step" : undefined}
          >
            {i < active ? (
              <Check className="size-3 text-status-accepted" aria-hidden />
            ) : (
              <span className="tabular-nums opacity-70">{i + 1}</span>
            )}
            {label}
          </span>
          {i < STEPS.length - 1 ? <span className="h-px w-3 bg-border" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

/**
 * Focused application view: the page on the left, an assist rail on the
 * right, nothing else. Rendered without the dock.
 */
export function ApplyMode({
  jobId,
  onExit,
  onInboxCountChange,
  onApplyNext,
}: {
  jobId: string;
  onExit: () => void;
  onInboxCountChange?: (count: number) => void;
  onApplyNext?: (jobId: number) => void;
}) {
  const [job, setJob] = useState<InboxJob | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nextId, setNextId] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setJob(null);
    setLoadError(null);
    void (async () => {
      try {
        const res = await api.jobs();
        if (cancelled) return;
        const found = res.jobs.find((j) => String(j.id) === jobId);
        if (!found) {
          setLoadError("That job no longer exists.");
          return;
        }
        setJob(found);
        const queue = res.jobs.filter(
          (j) => (j.status ?? "inbox") === "inbox" && j.id != null && String(j.id) !== jobId,
        );
        setNextId(queue[0]?.id ?? null);
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  // Esc leaves, unless the user is typing in the rail.
  const confirmingRef = useRef(false);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const el = document.activeElement as HTMLElement | null;
      if (el && /^(input|textarea|select)$/i.test(el.tagName)) {
        el.blur();
        return;
      }
      if (document.querySelector('[data-slot="dialog-overlay"], .driver-popover')) return;
      if (confirmingRef.current) return;
      onExit();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  if (loadError) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <p className="text-sm text-muted-foreground" role="alert">
          {loadError}
        </p>
        <Button variant="outline" onClick={onExit}>
          <ArrowLeft /> Back to pipeline
        </Button>
      </div>
    );
  }
  if (!job) {
    return (
      <div
        className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground"
        role="status"
      >
        <Loader2 className="size-5 animate-spin" aria-label="Loading" />
      </div>
    );
  }
  return (
    <Workspace
      key={job.id}
      job={job}
      nextId={nextId}
      onExit={onExit}
      onInboxCountChange={onInboxCountChange}
      onApplyNext={onApplyNext}
      confirmingRef={confirmingRef}
    />
  );
}

function Workspace({
  job,
  nextId,
  onExit,
  onInboxCountChange,
  onApplyNext,
  confirmingRef,
}: {
  job: InboxJob;
  nextId: number | null;
  onExit: () => void;
  onInboxCountChange?: (count: number) => void;
  onApplyNext?: (jobId: number) => void;
  confirmingRef: React.MutableRefObject<boolean>;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const placeholderRef = useRef<HTMLDivElement>(null);
  const state = useApplySession(job, placeholderRef);
  const { cvs, setCvs } = useCvs();
  const [cvId, setCvId] = useState<string | undefined>(undefined);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [confirming, setConfirmingState] = useState(false);
  const [marked, setMarked] = useState(false);
  const [markBusy, setMarkBusy] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const [railWidth, setRailWidth] = useState(readRailWidth);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [dragging, setDragging] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const tours = useTours();

  const setConfirming = useCallback(
    (v: boolean) => {
      confirmingRef.current = v;
      setConfirmingState(v);
    },
    [confirmingRef],
  );

  useEffect(() => {
    let cancelled = false;
    api
      .profile()
      .then((s) => {
        if (!cancelled) setProfile(s.profile);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const { session } = state;
  const hasForm = (session?.fields.length ?? 0) > 0;
  useEffect(() => {
    if (hasForm) tours.startOnce("apply");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasForm]);

  // Leave Tauri fullscreen when leaving apply mode.
  useEffect(
    () => () => {
      if (!isTauriApp()) return;
      void import("@tauri-apps/api/window")
        .then(({ getCurrentWindow }) => getCurrentWindow().setFullscreen(false))
        .catch(() => {});
    },
    [],
  );

  async function toggleFullscreen() {
    if (!isTauriApp()) return;
    try {
      const { getCurrentWindow } = await import("@tauri-apps/api/window");
      const win = getCurrentWindow();
      const next = !(await win.isFullscreen());
      await win.setFullscreen(next);
      setFullscreen(next);
    } catch {
      /* permission missing or unsupported */
    }
  }

  function toggleCollapsed() {
    setCollapsed((c) => {
      try {
        localStorage.setItem(RAIL_COLLAPSED_KEY, c ? "0" : "1");
      } catch {
        /* ignore */
      }
      return !c;
    });
  }

  function clampWidth(w: number): number {
    const total = stageRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    return Math.round(Math.min(RAIL_MAX, Math.max(RAIL_MIN, Math.min(w, total - STAGE_MIN))));
  }

  function persistWidth(w: number) {
    try {
      localStorage.setItem(RAIL_WIDTH_KEY, String(w));
    } catch {
      /* ignore */
    }
  }

  function onDragStart(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setDragging(true);
    const right = stageRef.current?.getBoundingClientRect().right ?? window.innerWidth;
    const move = (ev: PointerEvent) => setRailWidth(clampWidth(right - ev.clientX));
    const up = (ev: PointerEvent) => {
      el.releasePointerCapture(ev.pointerId);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setDragging(false);
      setRailWidth((w) => {
        persistWidth(w);
        return w;
      });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }

  function onDragKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = clampWidth(railWidth + (e.key === "ArrowLeft" ? 24 : -24));
    setRailWidth(next);
    persistWidth(next);
  }

  async function markApplied(force = false) {
    if (job.id == null) return;
    setMarkBusy(true);
    setMarkError(null);
    try {
      await api.setJobStatus(job.id, { status: "applied", force });
      setMarked(true);
      try {
        const res = await api.jobs("inbox");
        if (typeof res.counts?.inbox === "number") onInboxCountChange?.(res.counts.inbox);
      } catch {
        /* badge refresh is best effort */
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMarkError(msg);
    } finally {
      setMarkBusy(false);
    }
  }

  const canForce = markError != null && /cap reached|blacklisted/i.test(markError);

  const submitted = session?.status === "submitted" || session?.submitResult?.outcome === "submitted";
  const activeStep = submitted
    ? 3
    : confirming
      ? 3
      : !hasForm
        ? 0
        : state.missingRequired.length > 0
          ? 1
          : 2;

  const railVisible = !collapsed;

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="apply-mode">
      <header
        className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-card/70 px-3 backdrop-blur"
        data-tour="apply-topbar"
      >
        <Button variant="ghost" size="sm" onClick={onExit} aria-label="Back to pipeline">
          <ArrowLeft />
          <span className="hidden sm:inline">Pipeline</span>
        </Button>
        <div className="flex min-w-0 items-center gap-2.5">
          <CompanyLogo name={job.company} size={22} />
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold">{job.role}</p>
            <p className="truncate text-xs text-muted-foreground">{job.company}</p>
          </div>
        </div>
        <div className="flex-1" />
        <Stepper active={activeStep} />
        <div className="flex items-center gap-1">
          {isTauriApp() ? (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => void toggleFullscreen()}
              aria-label={fullscreen ? "Exit full screen" : "Enter full screen"}
            >
              {fullscreen ? <Minimize2 /> : <Maximize2 />}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={toggleCollapsed}
            aria-label={railVisible ? "Hide assist panel" : "Show assist panel"}
            aria-pressed={railVisible}
          >
            {railVisible ? <PanelRightClose /> : <PanelRightOpen />}
          </Button>
        </div>
      </header>

      {markError ? (
        <div
          className="flex items-center gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-sm text-destructive"
          role="alert"
        >
          <span className="min-w-0 flex-1">{markError}</span>
          {canForce ? (
            <Button size="sm" variant="outline" onClick={() => void markApplied(true)}>
              Mark applied anyway
            </Button>
          ) : null}
        </div>
      ) : null}

      <div ref={stageRef} className="flex min-h-0 flex-1">
        <div
          className="relative min-w-0 flex-1 bg-muted/30"
          data-tour="apply-webview"
          data-testid={state.embedded ? "apply-webview-stage" : "apply-stage"}
        >
          {state.embedded ? (
            <div ref={placeholderRef} className="absolute inset-0" data-testid="apply-webview">
              {!session ? (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  <Loader2 className="mr-2 size-4 animate-spin" aria-hidden />
                  Opening the application…
                </div>
              ) : null}
            </div>
          ) : (
            <BridgeStage state={state} />
          )}
        </div>

        {railVisible ? (
          <>
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize assist panel"
              tabIndex={0}
              onPointerDown={onDragStart}
              onKeyDown={onDragKey}
              className={cn(
                "relative z-10 w-1.5 shrink-0 cursor-col-resize bg-border/60 transition-colors hover:bg-primary/50 focus-visible:bg-primary/60 focus-visible:outline-none",
                dragging && "bg-primary/60",
              )}
            />
            <motion.aside
              aria-label="Application assistant"
              className="flex min-h-0 shrink-0 flex-col bg-card"
              style={{ width: railWidth }}
              initial={{ opacity: 0, x: 16 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.18 }}
            >
              <ApplyRail
                job={job}
                state={state}
                profile={profile}
                cvs={cvs}
                cvId={cvId}
                onCvChange={setCvId}
                onCvsChange={setCvs}
                confirming={confirming}
                setConfirming={setConfirming}
                marked={marked}
                markBusy={markBusy}
                onMarkApplied={() => void markApplied()}
                onNext={
                  nextId != null && onApplyNext ? () => onApplyNext(nextId) : undefined
                }
                onExit={onExit}
              />
            </motion.aside>
          </>
        ) : null}
      </div>
    </div>
  );
}
