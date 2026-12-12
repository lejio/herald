import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Inbox, Loader2, Search, ShieldCheck } from "lucide-react";
import {
  api,
  runCoverStream,
  runEvaluateStream,
  runTailoredCvStream,
  runTriageStream,
  type InboxJob,
  type JobCounts,
  type JobDetail,
  type JobEvaluation,
  type JobStatus,
  type VerifyInboxResult,
  type VerifyVerdict,
} from "../api";
import { Checkbox } from "@/components/ui/checkbox";
import { CompanyLogo } from "@/components/CompanyLogo";
import { ErrorBanner } from "@/components/ErrorBanner";
import { EvalProgress } from "@/components/EvalProgress";
import { JobActions, JobDetailPanel } from "@/components/JobDetailPanel";
import { PageHeader } from "@/components/PageHeader";
import { Segmented } from "@/components/ui/segmented";
import { EmptyState } from "@/components/form-kit";
import { Kbd, KbdHint } from "@/components/Kbd";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  JOB_STATUS_LABELS,
  JOB_STATUSES,
  type JobStatus as RouteStatus,
} from "@/lib/routing";
import {
  finishEvalSession,
  getEvalSession,
  pushEvalLog,
  pushEvalPhase,
  reattachEvalWorkers,
  setEvalWorkerId,
  startEvalSession,
  useEvalSession,
} from "@/lib/eval-session";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { ShortcutDef } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

/** Debounce before fetching a JD while the user is scrolling through jobs. */
const DETAIL_FETCH_DEBOUNCE_MS = 150;

const SPLIT_STORAGE_KEY = "px.jobsDetailWidth";
const SPLIT_MIN_DETAIL = 320;
const SPLIT_MIN_LIST = 320;
const SPLIT_GUTTER = 12;
const SPLIT_DEFAULT = 480;
const SPLIT_KEY_STEP = 24;

function readStoredDetailWidth(): number {
  try {
    const n = Number(localStorage.getItem(SPLIT_STORAGE_KEY));
    if (Number.isFinite(n) && n >= SPLIT_MIN_DETAIL) return n;
  } catch {
    /* storage unavailable */
  }
  return SPLIT_DEFAULT;
}

function jobKey(job: InboxJob): string {
  return String(job.id ?? job.url);
}

export function JobsPage({
  status,
  onStatusChange,
  onOpenCompany,
  onInboxCountChange,
  refreshSignal,
  registerSearchFocus,
  onGoScan,
  onGoSources,
  onGoActivity,
  onApply,
}: {
  onGoActivity?: () => void;
  status: RouteStatus;
  onStatusChange: (status: RouteStatus) => void;
  onOpenCompany?: (name: string) => void;
  onInboxCountChange?: (count: number) => void;
  refreshSignal?: number;
  registerSearchFocus?: (fn: () => void) => void;
  onGoScan?: () => void;
  onGoSources?: () => void;
  /** Open the focused apply view for a job. */
  onApply?: (jobId: number) => void;
}) {
  const [jobs, setJobs] = useState<InboxJob[]>([]);
  const [counts, setCounts] = useState<JobCounts | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [evalLog, setEvalLog] = useState<string>("");
  const [evaluation, setEvaluation] = useState<JobEvaluation | null>(null);
  const [workerHint, setWorkerHint] = useState<string | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [verifying, setVerifying] = useState(false);
  const [verifySummary, setVerifySummary] = useState<string | null>(null);
  const [verdicts, setVerdicts] = useState<Record<string, VerifyVerdict>>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailCache = useRef(new Map<number, JobDetail>());
  const detailScrollRef = useRef<HTMLDivElement>(null);
  const splitRef = useRef<HTMLDivElement>(null);
  const [detailWidth, setDetailWidth] = useState(readStoredDetailWidth);
  const [dragging, setDragging] = useState(false);
  async function refresh() {
    const res = await api.jobs(status);
    setJobs(res.jobs);
    // Drop selections for jobs that left this list.
    setChecked((prev) => {
      if (!prev.size) return prev;
      const urls = new Set(res.jobs.map((j) => j.url));
      const next = new Set([...prev].filter((u) => urls.has(u)));
      return next.size === prev.size ? prev : next;
    });
    setCounts(res.counts);
    if (typeof res.counts?.inbox === "number") {
      onInboxCountChange?.(res.counts.inbox);
    }
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, [status]);

  useEffect(() => {
    if (!refreshSignal) return;
    refresh().catch((e) => setError(e.message));
  }, [refreshSignal]);

  useEffect(() => {
    if (status !== "inbox") return;
    const id = window.setInterval(() => {
      refresh().catch(() => {});
    }, 4000);
    return () => window.clearInterval(id);
  }, [status]);

  useEffect(() => {
    registerSearchFocus?.(() => {
      searchRef.current?.focus();
      searchRef.current?.select();
    });
  }, [registerSearchFocus]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter((j) =>
      [j.company, j.role, j.location, j.url, j.compensation]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [jobs, query]);

  const selected =
    filtered.find((j) => jobKey(j) === selectedId) || filtered[0] || null;

  useEffect(() => {
    if (!filtered.length) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filtered.some((j) => jobKey(j) === selectedId)) {
      setSelectedId(jobKey(filtered[0]));
    }
  }, [filtered, selectedId]);

  useEffect(() => {
    if (!selectedId || !listRef.current) return;
    const el = listRef.current.querySelector(
      `[data-job-id="${CSS.escape(selectedId)}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  // --- Job detail panel: lazy, debounced, cached per job id. ---
  const selectedJobId = selected?.id ?? null;
  const selectedJobIdRef = useRef<number | null>(null);
  selectedJobIdRef.current = selectedJobId;

  useEffect(() => {
    if (!detailOpen || selectedJobId == null) {
      setDetailLoading(false);
      return;
    }
    const cached = detailCache.current.get(selectedJobId);
    setDetail(cached ?? null);
    setDetailError(null);
    if (cached) {
      setDetailLoading(false);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    const timer = window.setTimeout(() => {
      api
        .jobDetail(selectedJobId)
        .then((res) => {
          detailCache.current.set(selectedJobId, res.detail);
          if (!cancelled) setDetail(res.detail);
        })
        .catch((err) => {
          if (!cancelled) {
            setDetailError(err instanceof Error ? err.message : String(err));
          }
        })
        .finally(() => {
          if (!cancelled) setDetailLoading(false);
        });
    }, DETAIL_FETCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [detailOpen, selectedJobId]);

  const evalSession = useEvalSession(selectedJobId);
  const evalRunning = evalSession?.status === "running";

  useEffect(() => {
    void reattachEvalWorkers(selectedJobId);
    // Mount-only reattach; selected job changes handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (evalSession?.evaluation) setEvaluation(evalSession.evaluation);
  }, [evalSession?.evaluation]);

  useEffect(() => {
    setEvalLog("");
    setWorkerHint(null);
    if (selectedJobId == null) {
      setEvaluation(null);
      return;
    }
    void reattachEvalWorkers(selectedJobId);
    // Prefer live session result while an eval is in flight / just finished.
    const live = getEvalSession(selectedJobId);
    if (live?.evaluation) {
      setEvaluation(live.evaluation);
      return;
    }
    if (live?.status === "running") return;
    let cancelled = false;
    api
      .getJobEvaluation(selectedJobId)
      .then((res) => {
        if (!cancelled) setEvaluation(res.evaluation);
      })
      .catch(() => {
        if (!cancelled) setEvaluation(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedJobId]);

  const refreshDetail = useCallback(async (id: number) => {
    setDetailLoading(true);
    setDetailError(null);
    try {
      const res = await api.jobDetail(id, true);
      detailCache.current.set(id, res.detail);
      if (selectedJobIdRef.current === id) setDetail(res.detail);
    } catch (err) {
      if (selectedJobIdRef.current === id) {
        setDetailError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (selectedJobIdRef.current === id) setDetailLoading(false);
    }
  }, []);

  // --- Split view: draggable divider + independently scrolling panes. ---
  useEffect(() => {
    try {
      localStorage.setItem(SPLIT_STORAGE_KEY, String(Math.round(detailWidth)));
    } catch {
      /* storage unavailable */
    }
  }, [detailWidth]);

  function clampDetailWidth(w: number): number {
    const total = splitRef.current?.clientWidth ?? 0;
    const max = total
      ? Math.max(SPLIT_MIN_DETAIL, total - SPLIT_MIN_LIST - SPLIT_GUTTER)
      : Number.POSITIVE_INFINITY;
    return Math.round(Math.min(max, Math.max(SPLIT_MIN_DETAIL, w)));
  }

  function onGutterPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  }

  function onGutterPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || !splitRef.current) return;
    const rect = splitRef.current.getBoundingClientRect();
    setDetailWidth(clampDetailWidth(rect.right - e.clientX - SPLIT_GUTTER / 2));
  }

  function endGutterDrag(e: React.PointerEvent<HTMLDivElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  }

  function onGutterKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      setDetailWidth((w) => clampDetailWidth(w + SPLIT_KEY_STEP));
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      setDetailWidth((w) => clampDetailWidth(w - SPLIT_KEY_STEP));
    }
  }

  function scrollDetail(direction: 1 | -1) {
    const el = detailScrollRef.current;
    if (!el) return;
    el.scrollBy({ top: direction * el.clientHeight * 0.8 });
  }

  async function setStatus(job: InboxJob, next: JobStatus, force = false) {
    if (!job.id) return;
    setBusy(true);
    setError(null);
    try {
      await api.setJobStatus(job.id, { status: next, force });
      await refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/cap reached|blacklisted/i.test(msg) && !force) {
        if (confirm(`${msg}\n\nOverride and apply anyway?`)) {
          await setStatus(job, next, true);
          return;
        }
      }
      setError(msg);
    } finally {
      setBusy(false);
    }
  }

  async function remove(job: InboxJob) {
    setBusy(true);
    try {
      await api.updateInbox({ url: job.url, action: "remove" });
      setSelectedId(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function evaluate(job: InboxJob) {
    if (!job.id) return;
    const jobId = job.id;
    setBusy(true);
    setEvalLog("");
    setWorkerHint(null);
    setError(null);
    startEvalSession(jobId);
    try {
      // Starting an evaluation moves the job into the Evaluate stage.
      if ((job.status ?? "inbox") !== "evaluate") {
        await api.setJobStatus(jobId, { status: "evaluate" });
        onStatusChange("evaluate");
      }
      // Do not abort on unmount — session store keeps progress for remount.
      await runEvaluateStream({ jobId }, (ev) => {
        if (ev.type === "status") {
          if (ev.workerId || ev.id) setEvalWorkerId(jobId, ev.workerId || ev.id!);
          pushEvalPhase(jobId, ev.phase);
        }
        if (ev.type === "log") {
          pushEvalLog(jobId, ev.stream, ev.line);
        }
        if (ev.type === "error") {
          setError(ev.message);
          finishEvalSession(jobId, { error: ev.message });
        }
        if (ev.type === "done" && "evaluation" in ev) {
          const next = ev.evaluation as JobEvaluation | null | undefined;
          if (next) {
            setEvaluation(next);
            finishEvalSession(jobId, {
              evaluation: next,
              workerId: ev.workerId ?? null,
            });
          } else if (ev.workerId) {
            setEvalWorkerId(jobId, ev.workerId);
          }
        }
      });
      await refresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      finishEvalSession(jobId, { error: message });
    } finally {
      setBusy(false);
    }
  }

  async function tailorCv(job: InboxJob) {
    if (!job.id) return;
    setBusy(true);
    setEvalLog("");
    setWorkerHint("Generating tailored CV…");
    setError(null);
    try {
      await runTailoredCvStream({ jobId: job.id }, (ev) => {
        if (ev.type === "log") setEvalLog((prev) => `${prev}${ev.line}\n`);
        if (ev.type === "error") setError(ev.message);
        if (ev.type === "done") {
          setEvalLog((prev) => `${prev}\nTailored CV saved.\n`);
        }
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setWorkerHint(null);
    }
  }

  async function draftCover(job: InboxJob) {
    if (!job.id) return;
    setBusy(true);
    setEvalLog("");
    setWorkerHint("Drafting cover letter…");
    setError(null);
    try {
      await runCoverStream({ jobId: job.id }, (ev) => {
        if (ev.type === "log") setEvalLog((prev) => `${prev}${ev.line}\n`);
        if (ev.type === "error") setError(ev.message);
        if (ev.type === "done" && "result" in ev) {
          const result = ev.result as { markdown?: string };
          if (result?.markdown) {
            setEvalLog((prev) => `${prev}\n${result.markdown}\n`);
          }
        }
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setWorkerHint(null);
    }
  }

  async function triageSelected() {
    setBusy(true);
    setEvalLog("");
    setWorkerHint("Triaging inbox…");
    setError(null);
    try {
      const urls =
        checked.size > 0
          ? filtered.filter((j) => checked.has(j.url)).map((j) => j.url)
          : undefined;
      await runTriageStream({ urls, apply: true }, (ev) => {
        if (ev.type === "log") setEvalLog((prev) => `${prev}${ev.line}\n`);
        if (ev.type === "error") setError(ev.message);
        if (ev.type === "done" && "result" in ev) {
          const result = ev.result as {
            movedEvaluate?: number;
            movedSkip?: number;
          };
          setEvalLog(
            (prev) =>
              `${prev}\nMoved to evaluate: ${result.movedEvaluate ?? 0}, skipped: ${result.movedSkip ?? 0}\n`,
          );
        }
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      setWorkerHint(null);
    }
  }

  function openApply(job: InboxJob) {
    if (!job.id) {
      setError("This job can't be applied to from here (no id).");
      return;
    }
    onApply?.(job.id);
  }

  function moveSelection(delta: number) {
    if (!filtered.length) return;
    const key = selected ? jobKey(selected) : null;
    const idx = Math.max(0, filtered.findIndex((j) => jobKey(j) === key));
    const next =
      filtered[Math.min(filtered.length - 1, Math.max(0, idx + delta))];
    if (next) setSelectedId(jobKey(next));
  }

  const jobShortcuts: ShortcutDef[] = useMemo(() => {
    const withSelected = (run: (job: InboxJob) => void): (() => void) => () => {
      if (selected) run(selected);
    };
    return [
      {
        id: "jobs-down",
        label: "Next job",
        group: "Jobs",
        keys: [{ key: "j" }, { key: "ArrowDown" }],
        run: () => moveSelection(1),
      },
      {
        id: "jobs-up",
        label: "Previous job",
        group: "Jobs",
        keys: [{ key: "k" }, { key: "ArrowUp" }],
        run: () => moveSelection(-1),
      },
      {
        id: "jobs-detail",
        label: "Toggle job details",
        group: "Jobs",
        keys: [{ key: "Enter" }],
        when: () => Boolean(selected),
        run: () => setDetailOpen((open) => !open),
      },
      {
        id: "jobs-detail-close",
        label: "Close job details",
        group: "Jobs",
        keys: [{ key: "Escape" }],
        when: () => detailOpen,
        run: () => setDetailOpen(false),
      },
      {
        id: "jobs-detail-scroll-down",
        label: "Scroll details down",
        group: "Jobs",
        keys: [{ key: "PageDown" }],
        when: () => detailOpen,
        run: () => scrollDetail(1),
      },
      {
        id: "jobs-detail-scroll-up",
        label: "Scroll details up",
        group: "Jobs",
        keys: [{ key: "PageUp" }],
        when: () => detailOpen,
        run: () => scrollDetail(-1),
      },
      {
        id: "jobs-open",
        label: "Open job URL",
        group: "Jobs",
        keys: [{ key: "o" }],
        run: withSelected((job) => {
          if (job.url) window.open(job.url, "_blank", "noopener,noreferrer");
        }),
      },
      {
        id: "jobs-eval",
        label: "Evaluate",
        group: "Jobs",
        keys: [{ key: "e" }],
        run: withSelected((job) => {
          void evaluate(job);
        }),
      },
      {
        id: "jobs-to-evaluate",
        label: "Move to evaluate",
        group: "Jobs",
        keys: [{ key: "v" }],
        run: withSelected((job) => {
          void setStatus(job, "evaluate");
        }),
      },
      {
        id: "jobs-tailor-cv",
        label: "Generate tailored CV",
        group: "Jobs",
        keys: [{ key: "t", shift: true }],
        run: withSelected((job) => {
          void tailorCv(job);
        }),
      },
      {
        id: "jobs-cover",
        label: "Draft cover letter",
        group: "Jobs",
        keys: [{ key: "l", shift: true }],
        run: withSelected((job) => {
          void draftCover(job);
        }),
      },
      {
        id: "jobs-triage",
        label: "Triage inbox",
        group: "Jobs",
        keys: [{ key: "t" }],
        when: () => status === "inbox",
        run: () => {
          void triageSelected();
        },
      },
      {
        id: "jobs-apply",
        label: "Apply (open application)",
        group: "Jobs",
        keys: [{ key: "a" }],
        when: () => Boolean(selected) && selected?.status !== "applied",
        run: withSelected((job) => openApply(job)),
      },
      {
        id: "jobs-mark-applied",
        label: "Mark applied",
        group: "Jobs",
        keys: [{ key: "a", shift: true }],
        run: withSelected((job) => {
          void setStatus(job, "applied");
        }),
      },
      {
        id: "jobs-interview",
        label: "Mark interview",
        group: "Jobs",
        keys: [{ key: "i" }],
        run: withSelected((job) => {
          void setStatus(job, "interview");
        }),
      },
      {
        id: "jobs-reject",
        label: "Reject",
        group: "Jobs",
        keys: [{ key: "r" }],
        run: withSelected((job) => {
          void setStatus(job, "rejected");
        }),
      },
      {
        id: "jobs-skip",
        label: "Skip",
        group: "Jobs",
        keys: [{ key: "x" }],
        run: withSelected((job) => {
          void setStatus(job, "skip");
        }),
      },
      {
        id: "jobs-accept",
        label: "Accept",
        group: "Jobs",
        keys: [{ key: "c" }],
        when: () => Boolean(selected),
        run: withSelected((job) => {
          void setStatus(job, "accepted");
        }),
      },
      {
        id: "jobs-inbox",
        label: "Move to inbox",
        group: "Jobs",
        keys: [{ key: "b" }],
        run: withSelected((job) => {
          void setStatus(job, "inbox");
        }),
      },
      {
        id: "jobs-company",
        label: "Open company",
        group: "Jobs",
        keys: [{ key: "." }],
        run: withSelected((job) => {
          if (job.company) onOpenCompany?.(job.company);
        }),
      },
      ...JOB_STATUSES.map((s, i) => ({
        id: `jobs-tab-${s}`,
        label: `Status: ${JOB_STATUS_LABELS[s]}`,
        group: "Jobs",
        keys: [{ key: String(i + 1) }],
        run: () => onStatusChange(s),
      })),
    ];
  }, [filtered, selected, detailOpen, onStatusChange, onOpenCompany]);

  useShortcuts(jobShortcuts);

  const inboxCount = counts?.inbox ?? 0;

  const isInbox = status === "inbox";
  const filteredUrls = filtered.map((j) => j.url);
  const checkedCount = filteredUrls.filter((u) => checked.has(u)).length;
  const allChecked = filtered.length > 0 && checkedCount === filtered.length;
  // Selected rows win; otherwise an active search narrows scope; else everything.
  const verifyUrls: string[] | undefined =
    checkedCount > 0
      ? filteredUrls.filter((u) => checked.has(u))
      : query.trim()
        ? filteredUrls
        : undefined;
  const verifyLabel =
    checkedCount > 0
      ? `Verify (${checkedCount})`
      : query.trim()
        ? `Verify shown (${filtered.length})`
        : "Verify all";

  function toggleChecked(url: string, on: boolean) {
    setChecked((prev) => {
      const next = new Set(prev);
      if (on) next.add(url);
      else next.delete(url);
      return next;
    });
  }

  function toggleAll(on: boolean) {
    setChecked(on ? new Set(filteredUrls) : new Set());
  }

  function summarize(res: VerifyInboxResult): string {
    if (!res.checked) return "No jobs to verify.";
    const parts = [
      `${res.active} still available`,
      `${res.expired} expired (moved to Skip)`,
      `${res.uncertain} couldn't be determined`,
    ];
    if (res.skipped) parts.push(`${res.skipped} not checkable`);
    return `Checked ${res.checked}: ${parts.join(", ")}.`;
  }

  async function verify() {
    setVerifying(true);
    setBusy(true);
    setError(null);
    setVerifySummary(null);
    try {
      const res = await api.verifyInbox(verifyUrls);
      setVerdicts((prev) => {
        const next = { ...prev };
        for (const r of res.results) next[r.url] = r.result;
        return next;
      });
      setVerifySummary(summarize(res));
      setChecked(new Set());
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setVerifying(false);
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <PageHeader
        eyebrow="Pipeline"
        title="Your jobs"
        description="Triage with j / k, open details with Enter, press a to apply."
        meta={
          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
            {filtered.length}
            {query ? ` / ${jobs.length}` : ""} shown
          </span>
        }
        actions={
          <>
            {isInbox ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || filtered.length === 0}
                  onClick={() => void triageSelected()}
                  title="Cheap triage: move PASS jobs to Evaluate and FAIL jobs to Skip (T)"
                >
                  Triage
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || filtered.length === 0}
                  onClick={() => void verify()}
                  title="Check whether these jobs are still available. Expired jobs are moved to Skip."
                >
                  {verifying ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <ShieldCheck />
                  )}
                  {verifying ? "Verifying…" : verifyLabel}
                </Button>
              </>
            ) : null}
            <Input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search…"
              className="h-9 w-56"
              aria-label="Search jobs"
            />
          </>
        }
      />
      <div className="mb-4" data-tour="pipeline-tabs">
        <Segmented
          ariaLabel="Job status"
          value={status}
          onChange={(id) => onStatusChange(id as RouteStatus)}
          items={JOB_STATUSES.map((s) => ({
            id: s,
            label: JOB_STATUS_LABELS[s],
            badge: counts?.[s],
          }))}
        />
      </div>
      <ErrorBanner message={error} />
      {verifySummary ? (
        <div
          role="status"
          className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs"
        >
          <span>{verifySummary}</span>
          <span className="flex shrink-0 items-center gap-2">
            {onGoActivity ? (
              <button
                type="button"
                className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                onClick={onGoActivity}
              >
                View activity
              </button>
            ) : null}
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => setVerifySummary(null)}
              aria-label="Dismiss"
            >
              ×
            </button>
          </span>
        </div>
      ) : null}
      {verifying ? (
        <p className="mb-3 text-[11px] text-muted-foreground">
          Checking each posting in a headless browser — this can take a while
          for large inboxes.
        </p>
      ) : null}

      <div
        ref={splitRef}
        className={cn(
          "grid gap-3 lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)]",
          detailOpen && selected
            ? "lg:gap-0 lg:[grid-template-columns:var(--split-cols)]"
            : "lg:grid-cols-[minmax(0,1fr)_340px]",
          dragging && "cursor-col-resize select-none",
        )}
        style={
          {
            "--split-cols": `minmax(0,1fr) ${SPLIT_GUTTER}px min(${detailWidth}px, calc(100% - ${SPLIT_MIN_LIST + SPLIT_GUTTER}px))`,
          } as React.CSSProperties
        }
      >
        <div
          className="console-panel min-h-[420px] overscroll-contain lg:h-full lg:overflow-y-auto!"
          data-tour="pipeline-list"
        >
          {filtered.length === 0 ? (
            <div className="flex h-full min-h-[420px] items-center justify-center p-6">
              <EmptyState
                className="w-full max-w-md border-0 bg-transparent"
                icon={query ? <Search className="size-5" /> : <Inbox className="size-5" />}
                title={
                  query
                    ? "No matches"
                    : isInbox
                      ? "Your inbox is empty"
                      : `Nothing in ${JOB_STATUS_LABELS[status].toLowerCase()} yet`
                }
                description={
                  query
                    ? "Try a different search."
                    : isInbox
                      ? "Run a scan to pull in jobs that match your preferences."
                      : "Jobs you move here will show up in this list."
                }
                action={
                  query ? undefined : (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <Button type="button" onClick={onGoScan}>
                        Start a scan
                        <Kbd className="ml-1 border-primary-foreground/20 bg-primary-foreground/10 text-primary-foreground">
                          N
                        </Kbd>
                      </Button>
                      <Button type="button" variant="outline" onClick={onGoSources}>
                        Manage sources
                      </Button>
                    </div>
                  )
                }
              />
            </div>
          ) : (
            <>
            {isInbox ? (
              <div className="sticky top-0 z-10 flex items-center gap-2.5 border-b border-border bg-card px-2.5 py-1.5 text-[11px] text-muted-foreground">
                <Checkbox
                  checked={allChecked}
                  onCheckedChange={(v) => toggleAll(v === true)}
                  aria-label="Select all jobs"
                />
                <span>
                  {checkedCount > 0
                    ? `${checkedCount} selected`
                    : "Select jobs to verify only those"}
                </span>
              </div>
            ) : null}
            <ul ref={listRef} className="divide-y divide-border">
              {filtered.map((job) => {
                const id = jobKey(job);
                const active = selected ? jobKey(selected) === id : false;
                const meta = [job.location, job.compensation, job.postedAt]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li
                    key={id}
                    className={cn(
                      "flex items-center",
                      active ? "row-selected" : "hover:bg-muted/40",
                    )}
                  >
                    {isInbox ? (
                      <div className="pl-2.5">
                        <Checkbox
                          checked={checked.has(job.url)}
                          onCheckedChange={(v) =>
                            toggleChecked(job.url, v === true)
                          }
                          aria-label={`Select ${job.role || job.url}`}
                        />
                      </div>
                    ) : null}
                    <button
                      type="button"
                      data-job-id={id}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-1.5 text-left transition-colors"
                      onClick={() => setSelectedId(id)}
                    >
                      <CompanyLogo name={job.company || "?"} size={18} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] leading-tight">
                          <span className="font-medium">
                            {job.role || "Role"}
                          </span>
                          <span className="text-muted-foreground">
                            {" "}
                            · {job.company || "Unknown"}
                          </span>
                        </p>
                        {meta ? (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {meta}
                            {job.labels?.repost ? " · repost" : ""}
                          </p>
                        ) : null}
                      </div>
                      {isInbox && verdicts[job.url] === "active" ? (
                        <span
                          className="rounded border border-border px-1 font-mono text-[9px] text-emerald-500"
                          title="Verified available"
                        >
                          LIVE
                        </span>
                      ) : null}
                      {isInbox && verdicts[job.url] === "uncertain" ? (
                        <span
                          className="rounded border border-border px-1 font-mono text-[9px] text-muted-foreground"
                          title="Couldn't determine availability"
                        >
                          ?
                        </span>
                      ) : null}
                      {job.labels?.repost ? (
                        <span className="rounded border border-border px-1 font-mono text-[9px] text-muted-foreground">
                          RP
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
            </>
          )}
        </div>

        {detailOpen && selected ? (
          <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize job details"
            aria-valuemin={SPLIT_MIN_DETAIL}
            aria-valuenow={detailWidth}
            tabIndex={0}
            title="Drag to resize · double-click to reset"
            className="group hidden cursor-col-resize touch-none justify-center outline-none lg:flex"
            onPointerDown={onGutterPointerDown}
            onPointerMove={onGutterPointerMove}
            onPointerUp={endGutterDrag}
            onPointerCancel={endGutterDrag}
            onDoubleClick={() => setDetailWidth(clampDetailWidth(SPLIT_DEFAULT))}
            onKeyDown={onGutterKeyDown}
          >
            <div
              className={cn(
                "h-full w-px bg-border transition-colors group-hover:w-0.5 group-hover:bg-primary/60 group-focus-visible:w-0.5 group-focus-visible:bg-primary",
                dragging && "w-0.5 bg-primary",
              )}
            />
          </div>
          <aside
            className="console-panel lg:h-full"
            aria-label="Job details"
            data-tour="pipeline-detail"
          >
            {(
              <JobDetailPanel
                key={jobKey(selected)}
                job={selected}
                detail={selectedJobId == null ? null : detail}
                loading={detailLoading}
                error={
                  selectedJobId == null
                    ? "Details aren't available for this job."
                    : detailError
                }
                busy={busy || evalRunning}
                evalLog={evalLog}
                evalSession={evalSession}
                evaluation={evaluation ?? evalSession?.evaluation ?? null}
                workerHint={workerHint}
                scrollRef={detailScrollRef}
                onClose={() => setDetailOpen(false)}
                onRefresh={() => {
                  if (selectedJobId != null) void refreshDetail(selectedJobId);
                }}
                onOpenCompany={onOpenCompany}
                onSetStatus={(next) => void setStatus(selected, next)}
                onEvaluate={() => void evaluate(selected)}
                onRemove={() => void remove(selected)}
                onApply={() => openApply(selected)}
                onTailoredCv={() => void tailorCv(selected)}
                onCover={() => void draftCover(selected)}
              />
            )}
          </aside>
          </>
        ) : (
        <aside className="console-panel h-fit self-start p-3">
          {!selected ? (
            <p className="text-xs text-muted-foreground">
              Select a job — or press <Kbd>j</Kbd> / <Kbd>k</Kbd>
            </p>
          ) : (
            <div className="space-y-3">
              <div>
                <div>
                  <p className="text-sm font-medium leading-snug">
                    {selected.role}
                  </p>
                  <button
                    type="button"
                    className="text-xs text-muted-foreground hover:text-foreground hover:underline"
                    onClick={() => onOpenCompany?.(selected.company)}
                  >
                    {selected.company}
                    <span className="ml-1 opacity-60">·</span>
                  </button>
                </div>
                <a
                  href={selected.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-1.5 block truncate font-mono text-[10px] text-muted-foreground hover:text-foreground"
                >
                  {selected.url}
                </a>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                  {selected.location ? <span>{selected.location}</span> : null}
                  {selected.compensation ? (
                    <span>{selected.compensation}</span>
                  ) : null}
                  {selected.postedAt ? <span>{selected.postedAt}</span> : null}
                  {inboxCount > 0 && status === "inbox" ? (
                    <span className="font-mono tabular-nums">
                      inbox {inboxCount}
                    </span>
                  ) : null}
                </div>
              </div>

              <JobActions
                job={selected}
                busy={busy || evalRunning}
                onSetStatus={(next) => void setStatus(selected, next)}
                onEvaluate={() => void evaluate(selected)}
                onRemove={() => void remove(selected)}
                onApply={() => openApply(selected)}
              />

              <div className="flex flex-wrap gap-2 border-t border-border pt-2 text-[10px] text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <KbdHint keys={["⏎"]} /> details
                </span>
                <span className="inline-flex items-center gap-1">
                  <KbdHint keys={["o"]} /> open
                </span>
                <span className="inline-flex items-center gap-1">
                  <KbdHint keys={["j", "k"]} /> move
                </span>
                <span className="inline-flex items-center gap-1">
                  <KbdHint keys={["/"]} /> search
                </span>
              </div>

              {evalSession ? (
                <EvalProgress session={evalSession} compact />
              ) : evalLog ? (
                <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap">
                  {evalLog}
                </pre>
              ) : null}
            </div>
          )}
        </aside>
        )}
      </div>
    </div>
  );
}
