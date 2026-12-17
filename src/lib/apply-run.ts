/**
 * Sequential apply run: an ordered queue of job ids from Filtered (Focused Apply)
 * or from a checked Inbox selection (Apply selected). Lives in sessionStorage so
 * a refresh mid-run can resume; cleared when the run ends or the user leaves
 * Apply without a queue.
 */

const STORAGE_KEY = "herald:apply-run";
const LEGACY_STORAGE_KEY = "project-x:apply-run";

export type ApplyRunKind = "focused" | "selected";

export type ApplyRun = {
  /** Ordered job ids in this run. */
  jobIds: number[];
  /** When the run was started (ISO). */
  startedAt: string;
  /** Filtered Focused Apply vs Inbox Apply selected. Omitted on older runs. */
  kind?: ApplyRunKind;
};

export type ApplyRunProgress = {
  run: ApplyRun;
  /** 0-based index of currentJobId in the queue, or -1 if not in the run. */
  index: number;
  /** 1-based position for display when index >= 0. */
  current: number;
  total: number;
  /** Next job id after current, or null if this is the last / not in run. */
  nextId: number | null;
  /** True when current is the last job in the queue. */
  isLast: boolean;
  /** Queue source; defaults to Focused Apply for older runs. */
  kind: ApplyRunKind;
};

function isApplyRunKind(value: unknown): value is ApplyRunKind {
  return value === "focused" || value === "selected";
}

function isValidRun(value: unknown): value is ApplyRun {
  if (!value || typeof value !== "object") return false;
  const v = value as ApplyRun;
  return (
    Array.isArray(v.jobIds) &&
    v.jobIds.length > 0 &&
    v.jobIds.every((id) => typeof id === "number" && Number.isFinite(id)) &&
    typeof v.startedAt === "string" &&
    (v.kind == null || isApplyRunKind(v.kind))
  );
}

export function applyRunKind(run?: ApplyRun | null): ApplyRunKind {
  return run?.kind === "selected" ? "selected" : "focused";
}

export function applyRunTitle(run?: ApplyRun | null): string {
  return applyRunKind(run) === "selected" ? "Apply selected" : "Focused Apply";
}

export function createApplyRun(
  jobIds: number[],
  kind: ApplyRunKind = "focused",
): ApplyRun {
  const unique: number[] = [];
  const seen = new Set<number>();
  for (const id of jobIds) {
    const n = Number(id);
    if (!Number.isFinite(n) || seen.has(n)) continue;
    seen.add(n);
    unique.push(n);
  }
  if (unique.length === 0) {
    throw new Error("Apply run needs at least one job.");
  }
  return { jobIds: unique, startedAt: new Date().toISOString(), kind };
}

export function saveApplyRun(run: ApplyRun | null): void {
  try {
    if (!run || run.jobIds.length === 0) {
      sessionStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(run));
    sessionStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    /* private mode / quota — run still works in-memory via App state */
  }
}

export function loadApplyRun(): ApplyRun | null {
  try {
    const raw =
      sessionStorage.getItem(STORAGE_KEY) ||
      sessionStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (!isValidRun(parsed)) return null;
    if (!sessionStorage.getItem(STORAGE_KEY)) {
      sessionStorage.setItem(STORAGE_KEY, raw);
      sessionStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearApplyRun(): void {
  saveApplyRun(null);
}

export function applyRunProgress(
  run: ApplyRun | null | undefined,
  currentJobId: string | number | null | undefined,
): ApplyRunProgress | null {
  if (!run || run.jobIds.length === 0) return null;
  const id =
    currentJobId == null || currentJobId === ""
      ? NaN
      : Number(currentJobId);
  const index = Number.isFinite(id) ? run.jobIds.indexOf(id) : -1;
  const nextId =
    index >= 0 && index < run.jobIds.length - 1 ? run.jobIds[index + 1]! : null;
  return {
    run,
    index,
    current: index >= 0 ? index + 1 : 0,
    total: run.jobIds.length,
    nextId,
    isLast: index >= 0 && index === run.jobIds.length - 1,
    kind: applyRunKind(run),
  };
}
