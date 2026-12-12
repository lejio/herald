import { useSyncExternalStore } from "react";
import {
  api,
  type JobEvaluation,
  type WorkerLogEntry,
  type WorkerSnapshot,
} from "@/api";
import {
  isTerminalPhase,
  timelineEventFromLog,
  timelineEventFromPhase,
  type EvalPhase,
  type EvalTimelineEvent,
} from "@/lib/eval-progress";

export type EvalSessionStatus = "running" | "done" | "error";

export type EvalLogLine = {
  stream: string;
  line: string;
  ts?: string;
};

export type EvalSession = {
  jobId: number;
  workerId: string | null;
  status: EvalSessionStatus;
  phase: EvalPhase;
  events: EvalTimelineEvent[];
  log: EvalLogLine[];
  evaluation: JobEvaluation | null;
  error: string | null;
  startedAt: string;
  updatedAt: string;
};

type Store = Map<number, EvalSession>;

const sessions: Store = new Map();
const listeners = new Set<() => void>();
const polling = new Map<number, ReturnType<typeof setInterval>>();

let snapshotVersion = 0;
let cachedSnapshot: ReadonlyMap<number, EvalSession> = new Map(sessions);

function emit() {
  snapshotVersion += 1;
  cachedSnapshot = new Map(sessions);
  for (const l of listeners) l();
}

function nowIso() {
  return new Date().toISOString();
}

function appendUniqueEvent(
  events: EvalTimelineEvent[],
  event: EvalTimelineEvent,
): EvalTimelineEvent[] {
  const last = events[events.length - 1];
  if (last && last.kind === event.kind && last.label === event.label) {
    return events;
  }
  return [...events, event];
}

export function getEvalSession(jobId: number | null | undefined): EvalSession | null {
  if (jobId == null) return null;
  return sessions.get(jobId) ?? null;
}

export function getEvalSessionsSnapshot(): ReadonlyMap<number, EvalSession> {
  return cachedSnapshot;
}

export function subscribeEvalSessions(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useEvalSession(jobId: number | null | undefined): EvalSession | null {
  return useSyncExternalStore(
    subscribeEvalSessions,
    () => getEvalSession(jobId),
    () => null,
  );
}

export function startEvalSession(jobId: number): EvalSession {
  stopPolling(jobId);
  const startedAt = nowIso();
  const session: EvalSession = {
    jobId,
    workerId: null,
    status: "running",
    phase: "starting",
    events: [timelineEventFromPhase("starting", startedAt)],
    log: [],
    evaluation: null,
    error: null,
    startedAt,
    updatedAt: startedAt,
  };
  sessions.set(jobId, session);
  emit();
  return session;
}

export function setEvalWorkerId(jobId: number, workerId: string) {
  const cur = sessions.get(jobId);
  if (!cur) return;
  sessions.set(jobId, { ...cur, workerId, updatedAt: nowIso() });
  emit();
}

export function pushEvalPhase(
  jobId: number,
  phase: EvalPhase,
  extra?: { provider?: string; score?: number | null; action?: string | null },
) {
  const cur = sessions.get(jobId);
  if (!cur) return;
  const at = nowIso();
  const events = appendUniqueEvent(
    cur.events,
    timelineEventFromPhase(phase, at, extra),
  );
  sessions.set(jobId, {
    ...cur,
    phase,
    events,
    updatedAt: at,
    status: phase === "error" ? "error" : cur.status,
  });
  emit();
}

export function pushEvalLog(
  jobId: number,
  stream: string,
  line: string,
  ts?: string,
) {
  const cur = sessions.get(jobId);
  if (!cur) return;
  const at = ts || nowIso();
  const log = [...cur.log, { stream, line, ts: at }];
  let events = cur.events;
  const fromLog = timelineEventFromLog(line, at, stream);
  if (fromLog) events = appendUniqueEvent(events, fromLog);
  sessions.set(jobId, { ...cur, log, events, updatedAt: at });
  emit();
}

export function finishEvalSession(
  jobId: number,
  result: {
    evaluation?: JobEvaluation | null;
    error?: string | null;
    workerId?: string | null;
  },
) {
  const cur = sessions.get(jobId);
  if (!cur) return;
  // A trailing done event without a result must not clobber a prior error.
  if (
    cur.status === "error" &&
    !result.evaluation &&
    !(result.error && result.error.length > 0)
  ) {
    if (result.workerId) {
      sessions.set(jobId, {
        ...cur,
        workerId: result.workerId,
        updatedAt: nowIso(),
      });
      emit();
    }
    return;
  }
  const at = nowIso();
  const error = result.error ?? null;
  const evaluation = (result.evaluation as JobEvaluation | null) ?? null;
  let events = cur.events;
  if (error) {
    events = appendUniqueEvent(events, {
      id: `error-${at}`,
      kind: "error",
      label: "Evaluation failed",
      detail: error,
      at,
    });
  } else if (evaluation) {
    events = appendUniqueEvent(
      events,
      timelineEventFromPhase("done", at, {
        score: evaluation.score ?? null,
        action: evaluation.action ?? null,
      }),
    );
  }
  sessions.set(jobId, {
    ...cur,
    workerId: result.workerId ?? cur.workerId,
    status: error ? "error" : "done",
    phase: error ? "error" : "done",
    evaluation,
    error,
    events,
    updatedAt: at,
  });
  stopPolling(jobId);
  emit();
}

function stopPolling(jobId: number) {
  const handle = polling.get(jobId);
  if (handle) {
    clearInterval(handle);
    polling.delete(jobId);
  }
}

function applyWorkerSnapshot(jobId: number, worker: WorkerSnapshot) {
  const at = nowIso();
  const existing = sessions.get(jobId);
  const log: EvalLogLine[] = (worker.log ?? []).map((entry: WorkerLogEntry) => ({
    stream: entry.stream,
    line: entry.line,
    ts: entry.ts,
  }));

  let events: EvalTimelineEvent[] = existing?.events ?? [];
  if (!existing) {
    events = [
      timelineEventFromPhase(
        (worker.phase as EvalPhase) || "starting",
        worker.startedAt || at,
      ),
    ];
  } else if (worker.phase && worker.phase !== existing.phase) {
    events = appendUniqueEvent(
      events,
      timelineEventFromPhase(worker.phase as EvalPhase, at),
    );
  }
  for (const entry of log) {
    const fromLog = timelineEventFromLog(
      entry.line,
      entry.ts || at,
      entry.stream,
    );
    if (fromLog) events = appendUniqueEvent(events, fromLog);
  }

  const status: EvalSessionStatus =
    worker.status === "error" || worker.status === "cancelled"
      ? "error"
      : worker.status === "done"
        ? "done"
        : "running";

  const evaluation =
    status === "done" && worker.result
      ? (worker.result as JobEvaluation)
      : (existing?.evaluation ?? null);

  sessions.set(jobId, {
    jobId,
    workerId: worker.id,
    status,
    phase: (worker.phase as EvalPhase) || (status === "done" ? "done" : "running"),
    events,
    log: log.length ? log : existing?.log ?? [],
    evaluation,
    error: worker.error ?? null,
    startedAt: worker.startedAt || existing?.startedAt || at,
    updatedAt: at,
  });
  emit();

  if (status === "running") {
    ensurePolling(jobId, worker.id);
  } else {
    stopPolling(jobId);
  }
}

function ensurePolling(jobId: number, workerId: string) {
  if (polling.has(jobId)) return;
  const handle = setInterval(() => {
    void (async () => {
      try {
        const res = await api.getWorker(workerId);
        applyWorkerSnapshot(jobId, res.worker);
        if (res.worker.status !== "running") stopPolling(jobId);
      } catch {
        stopPolling(jobId);
      }
    })();
  }, 1200);
  polling.set(jobId, handle);
}

/** Hydrate from an existing worker (remount / job reselect). */
export function hydrateEvalSessionFromWorker(
  jobId: number,
  worker: WorkerSnapshot,
) {
  applyWorkerSnapshot(jobId, worker);
}

/**
 * On pipeline remount: find evaluate workers for known/selected jobs and
 * restore sessions. Polls any still running.
 */
export async function reattachEvalWorkers(preferredJobId?: number | null) {
  try {
    const { workers } = await api.listWorkers();
    const evaluateWorkers = workers.filter((w) => w.kind === "evaluate" && w.jobId != null);
    for (const w of evaluateWorkers) {
      const jobId = Number(w.jobId);
      const existing = sessions.get(jobId);
      // Prefer live running workers; also pick up recent finished if we have no session.
      if (w.status === "running" || !existing) {
        hydrateEvalSessionFromWorker(jobId, w);
      }
    }
    if (preferredJobId != null) {
      const match = evaluateWorkers.find(
        (w) => Number(w.jobId) === preferredJobId,
      );
      if (match) hydrateEvalSessionFromWorker(preferredJobId, match);
    }
  } catch {
    /* bridge may be down */
  }
}

/** Test helper — wipe all sessions/pollers. */
export function resetEvalSessionsForTests() {
  for (const jobId of [...polling.keys()]) stopPolling(jobId);
  sessions.clear();
  emit();
}

// Keep version readable for debugging / tests.
export function evalSessionStoreVersion() {
  return snapshotVersion;
}

export { isTerminalPhase };
