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
  SkipForward,
} from "lucide-react";
import { api, type InboxJob, type UserProfile } from "@/api";
import { ApplyRail } from "@/components/apply/ApplyRail";
import { BridgeStage } from "@/components/apply/BridgeStage";
import { useApplySession } from "@/components/apply/useApplySession";
import { useAssistantOptional } from "@/components/assistant/AssistantProvider";
import { CompanyLogo } from "@/components/CompanyLogo";
import { useCvs } from "@/components/profile/CvLibrary";
import { Button } from "@/components/ui/button";
import { summarizeFields } from "@/lib/assistant-tools";
import { isTauriApp } from "@/lib/native-apply";
import { useDataChanged } from "@/lib/data-events";
import { useTours } from "@/lib/tours";
import {
  registerApplyMcpBridge,
  registerApplyMcpSnapshot,
} from "@/lib/ui-mcp-bridge";
import {
  applyRunProgress,
  type ApplyRun,
} from "@/lib/apply-run";
import { cn } from "@/lib/utils";

const RAIL_RATIO_KEY = "px.applyRailRatio";
/** Legacy pixel width; migrated into a ratio once. */
const RAIL_WIDTH_KEY = "px.applyRailWidth";
const RAIL_COLLAPSED_KEY = "px.applyRailCollapsed";
const RAIL_MIN = 320;
/** Drag handle between the page and the assist rail (`w-1.5`). */
const RAIL_GUTTER = 6;
/** Keep at least this much room for the page itself. */
const STAGE_MIN = 420;
/** Fraction of the stage row claimed by the assist rail. */
const RAIL_RATIO_DEFAULT = 0.32;
const RAIL_RATIO_MIN = 0.18;
const RAIL_RATIO_MAX = 0.48;
const RAIL_RATIO_STEP = 0.02;

function clampRailRatio(ratio: number): number {
  if (!Number.isFinite(ratio)) return RAIL_RATIO_DEFAULT;
  return Math.min(RAIL_RATIO_MAX, Math.max(RAIL_RATIO_MIN, ratio));
}

function readRailRatio(): number {
  try {
    const stored = Number(localStorage.getItem(RAIL_RATIO_KEY));
    if (Number.isFinite(stored) && stored > 0 && stored < 1) return clampRailRatio(stored);
    // Migrate the old fixed-pixel preference into a ratio of a typical window.
    const legacy = Number(localStorage.getItem(RAIL_WIDTH_KEY));
    if (Number.isFinite(legacy) && legacy >= RAIL_MIN) {
      return clampRailRatio(legacy / 1280);
    }
  } catch {
    /* storage unavailable */
  }
  return RAIL_RATIO_DEFAULT;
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
  applyRun,
  onRunComplete,
}: {
  jobId: string;
  onExit: () => void;
  onInboxCountChange?: (count: number) => void;
  onApplyNext?: (jobId: number) => void;
  /** Active Focused Apply queue; when set, Mark as applied advances to the next id. */
  applyRun?: ApplyRun | null;
  /** Called when the last job in a Focused Apply run is marked applied. */
  onRunComplete?: () => void;
}) {
  const [job, setJob] = useState<InboxJob | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [nextId, setNextId] = useState<number | null>(null);
  const progress = applyRunProgress(applyRun, jobId);
  const inFocusedRun = progress != null && progress.index >= 0;

  useEffect(() => {
    let cancelled = false;
    // Keep the current Workspace mounted while the next job loads — blanking
    // to a spinner (and remounting) made the whole window jump on every job.
    setLoadError(null);
    void (async () => {
      try {
        const res = await api.jobs();
        if (cancelled) return;
        const found = res.jobs.find((j) => String(j.id) === jobId);
        if (!found) {
          setJob(null);
          setLoadError("That job no longer exists.");
          return;
        }
        setJob(found);
        // Focused Apply uses the run queue; otherwise fall back to Ready, then inbox.
        if (progress && progress.nextId != null) {
          setNextId(progress.nextId);
        } else if (progress && progress.isLast) {
          setNextId(null);
        } else {
          const ready = res.jobs.filter(
            (j) =>
              (j.status ?? "inbox") === "ready" &&
              j.id != null &&
              String(j.id) !== jobId,
          );
          if (ready.length > 0) {
            setNextId(ready[0]?.id ?? null);
          } else {
            const inbox = res.jobs.filter(
              (j) =>
                (j.status ?? "inbox") === "inbox" &&
                j.id != null &&
                String(j.id) !== jobId,
            );
            setNextId(inbox[0]?.id ?? null);
          }
        }
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : String(err));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jobId, progress?.nextId, progress?.isLast]);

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
      job={job}
      nextId={nextId}
      onExit={onExit}
      onInboxCountChange={onInboxCountChange}
      onApplyNext={onApplyNext}
      confirmingRef={confirmingRef}
      runProgress={inFocusedRun ? progress : null}
      onRunComplete={onRunComplete}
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
  runProgress,
  onRunComplete,
}: {
  job: InboxJob;
  nextId: number | null;
  onExit: () => void;
  onInboxCountChange?: (count: number) => void;
  onApplyNext?: (jobId: number) => void;
  confirmingRef: React.MutableRefObject<boolean>;
  runProgress: ReturnType<typeof applyRunProgress>;
  onRunComplete?: () => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const placeholderRef = useRef<HTMLDivElement>(null);
  const state = useApplySession(job, placeholderRef);
  const assistant = useAssistantOptional();
  const bridgeRef = useRef(state.assistantBridge);
  bridgeRef.current = state.assistantBridge;
  const registerApply = assistant?.registerApply;
  // Let the AI assistant read and fill the form that's open here.
  useEffect(() => registerApply?.(() => bridgeRef.current), [registerApply]);

  // Richer apply snapshot + bridge for the external MCP server.
  useEffect(() => {
    const unsubBridge = registerApplyMcpBridge(() => bridgeRef.current);
    const unsubSnap = registerApplyMcpSnapshot(() => {
      const fields = state.assistantBridge.fields();
      const current = state.current;
      const currentField =
        current == null ? null : fields.find((f) => f.index === current) ?? null;
      const draftEntries: Record<string, string> = {};
      for (const [k, v] of Object.entries(state.drafts)) {
        if (v != null && String(v).length) draftEntries[k] = String(v);
      }
      return {
        active: true as const,
        jobId: state.assistantBridge.jobId,
        sid: state.session?.id ?? null,
        driver: state.embedded ? ("embedded" as const) : ("bridge" as const),
        currentFieldIndex: current,
        currentFieldKey: currentField
          ? currentField.label || currentField.name || String(currentField.index)
          : null,
        drafts: draftEntries,
        fieldCount: fields.length,
        fields: summarizeFields(fields),
      };
    });
    return () => {
      unsubBridge();
      unsubSnap();
    };
  }, [
    state.assistantBridge,
    state.current,
    state.drafts,
    state.session?.id,
    state.embedded,
  ]);
  const { cvs, setCvs } = useCvs();
  const [cvId, setCvId] = useState<string | undefined>(undefined);

  // Prefer a job-tailored CV when one was generated during Evaluate.
  useEffect(() => {
    const tailored = job.tailoredCvId;
    if (!tailored || !cvs?.some((c) => c.id === tailored)) return;
    setCvId(tailored);
  }, [job.tailoredCvId, cvs]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [confirming, setConfirmingState] = useState(false);
  const [marked, setMarked] = useState(false);
  const [markBusy, setMarkBusy] = useState(false);
  const [skipBusy, setSkipBusy] = useState(false);
  const [markError, setMarkError] = useState<string | null>(null);
  const [railRatio, setRailRatio] = useState(readRailRatio);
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

  // Workspace stays mounted across Focused Apply jobs; reset per-job UI.
  useEffect(() => {
    setMarked(false);
    setMarkBusy(false);
    setSkipBusy(false);
    setMarkError(null);
    setConfirming(false);
  }, [job.id, setConfirming]);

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

  // Keep the autofill hints current when the assistant updates the profile.
  useDataChanged("profile", () => {
    api
      .profile()
      .then((s) => setProfile(s.profile))
      .catch(() => {});
  });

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

  function persistRatio(ratio: number) {
    try {
      localStorage.setItem(RAIL_RATIO_KEY, String(ratio));
    } catch {
      /* ignore */
    }
  }

  function ratioFromPointer(clientX: number): number {
    const rect = stageRef.current?.getBoundingClientRect();
    const total = rect?.width ?? window.innerWidth;
    const usable = total - RAIL_GUTTER;
    if (usable <= 0) return railRatio;
    const railPx = (rect?.right ?? window.innerWidth) - clientX;
    return clampRailRatio(railPx / usable);
  }

  function onDragStart(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    setDragging(true);
    const move = (ev: PointerEvent) => setRailRatio(ratioFromPointer(ev.clientX));
    const up = (ev: PointerEvent) => {
      el.releasePointerCapture(ev.pointerId);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setDragging(false);
      setRailRatio((r) => {
        const next = clampRailRatio(r);
        persistRatio(next);
        return next;
      });
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  }

  function onDragKey(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const next = clampRailRatio(
      railRatio + (e.key === "ArrowLeft" ? RAIL_RATIO_STEP : -RAIL_RATIO_STEP),
    );
    setRailRatio(next);
    persistRatio(next);
  }

  async function refreshInboxBadge() {
    try {
      const res = await api.jobs("ready");
      if (typeof res.counts?.inbox === "number") onInboxCountChange?.(res.counts.inbox);
    } catch {
      /* badge refresh is best effort */
    }
  }

  /** Focused Apply: move to the next selected job, or finish the run. */
  function advanceFocusedRun() {
    if (!runProgress) return;
    if (runProgress.nextId != null && onApplyNext) {
      onApplyNext(runProgress.nextId);
      return;
    }
    onRunComplete?.();
    onExit();
  }

  async function markApplied(force = false) {
    if (job.id == null) return;
    setMarkBusy(true);
    setMarkError(null);
    try {
      await api.setJobStatus(job.id, { status: "applied", force });
      setMarked(true);
      await refreshInboxBadge();
      // Focused Apply: Mark as applied advances to the next selected job.
      if (runProgress) advanceFocusedRun();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMarkError(msg);
    } finally {
      setMarkBusy(false);
    }
  }

  async function skipJob() {
    if (job.id == null || markBusy || skipBusy || marked) return;
    setSkipBusy(true);
    setMarkError(null);
    try {
      await api.setJobStatus(job.id, { status: "skip" });
      await refreshInboxBadge();
      if (runProgress) {
        advanceFocusedRun();
        return;
      }
      onExit();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setMarkError(msg);
    } finally {
      setSkipBusy(false);
    }
  }

  const canForce = markError != null && /cap reached|blacklisted/i.test(markError);
  const statusBusy = markBusy || skipBusy;
  const skipLabel = runProgress
    ? runProgress.isLast
      ? "Skip · finish run"
      : `Skip · next (${runProgress.current}/${runProgress.total})`
    : "Skip";

  const submitted = session?.status === "submitted" || session?.submitResult?.outcome === "submitted";
  const canSkip = !submitted && !marked && !statusBusy;
  const activeStep = submitted
    ? 3
    : confirming
      ? 3
      : !hasForm
        ? 0
        : state.missingRequired.length > 0
          ? 1
          : 2;

  // The assistant sits over the rail, so keep the rail open while it's in use.
  const assistantOpen = assistant?.open ?? false;
  const railVisible = !collapsed || assistantOpen;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col" data-testid="apply-mode">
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
        {runProgress ? (
          <div
            className="hidden items-center gap-2 sm:flex"
            aria-label={`Focused Apply ${runProgress.current} of ${runProgress.total}`}
          >
            <span className="rounded-md bg-accent px-2 py-1 text-xs font-medium text-accent-foreground tabular-nums">
              {runProgress.current} / {runProgress.total}
            </span>
            <div
              className="h-1.5 w-24 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={runProgress.total}
              aria-valuenow={runProgress.current}
            >
              <div
                className="h-full rounded-full bg-status-ready transition-[width] duration-300"
                style={{
                  width: `${Math.round((runProgress.current / runProgress.total) * 100)}%`,
                }}
              />
            </div>
          </div>
        ) : null}
        <div className="flex-1" />
        <Stepper active={activeStep} />
        <div className="flex items-center gap-1">
          {canSkip || skipBusy ? (
            <Button
              variant="ghost"
              size="sm"
              disabled={!canSkip}
              onClick={() => void skipJob()}
              aria-label={skipLabel}
              title="Pass on this job and move on"
            >
              {skipBusy ? <Loader2 className="animate-spin" /> : <SkipForward />}
              <span className="hidden sm:inline">{skipLabel}</span>
            </Button>
          ) : null}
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

      <div
        ref={stageRef}
        className="grid min-h-0 flex-1 overflow-hidden"
        style={{
          // fr weights keep the stage/rail ratio as the window resizes;
          // minmax floors protect each pane when the window is narrow.
          gridTemplateColumns: railVisible
            ? `minmax(${STAGE_MIN}px, ${1 - railRatio}fr) ${RAIL_GUTTER}px minmax(${RAIL_MIN}px, ${railRatio}fr)`
            : "minmax(0, 1fr)",
        }}
      >
        <div
          className="relative min-h-0 min-w-0 bg-muted/30"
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
              aria-valuemin={Math.round(RAIL_RATIO_MIN * 100)}
              aria-valuemax={Math.round(RAIL_RATIO_MAX * 100)}
              aria-valuenow={Math.round(railRatio * 100)}
              aria-label="Resize assist panel"
              tabIndex={0}
              onPointerDown={onDragStart}
              onKeyDown={onDragKey}
              className={cn(
                "relative z-10 cursor-col-resize bg-border/60 transition-colors hover:bg-primary/50 focus-visible:bg-primary/60 focus-visible:outline-none",
                dragging && "bg-primary/60",
              )}
            />
            <motion.aside
              aria-label="Application assistant"
              className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-card"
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
                skipBusy={skipBusy}
                onMarkApplied={() => void markApplied()}
                onSkip={canSkip || skipBusy ? () => void skipJob() : undefined}
                onNext={
                  runProgress
                    ? undefined
                    : nextId != null && onApplyNext
                      ? () => onApplyNext(nextId)
                      : undefined
                }
                onExit={onExit}
                focusedRun={
                  runProgress
                    ? {
                        current: runProgress.current,
                        total: runProgress.total,
                        isLast: runProgress.isLast,
                      }
                    : null
                }
              />
            </motion.aside>
          </>
        ) : null}
      </div>
    </div>
  );
}
