import { getDb } from "./db.mjs";
import { getVerifyProgress } from "./inbox.mjs";
import { SCAN_TYPES, getActiveScan, getScanSession } from "./scan-runner.mjs";
import { getAutoFilterProgress } from "./auto-filter.mjs";
import { getBulkRuns } from "./bulk-run.mjs";
import { listRunningWorkers } from "./workers.mjs";

function jobLabelForId(jobId) {
  if (jobId == null) return null;
  try {
    const row = getDb()
      .prepare(`SELECT role, company, url FROM inbox_jobs WHERE id = ?`)
      .get(Number(jobId));
    if (!row) return null;
    return (
      [row.role, row.company].filter(Boolean).join(" · ") || row.url || null
    );
  } catch {
    return null;
  }
}

/**
 * Activities that are in flight right now, with live progress. These are not
 * in the activity log yet (entries are written on completion).
 *
 * @returns {Array<{
 *   id: string,
 *   kind: string,
 *   startedAt: string,
 *   title: string,
 *   progress?: { done: number, total: number },
 *   stats: Array<{ label: string, value: number }>,
 *   current?: string,
 * }>}
 */
export function listRunningActivities() {
  const running = [];

  const verify = getVerifyProgress();
  if (verify) {
    const current = verify.current
      ? [verify.current.title, verify.current.company]
          .filter(Boolean)
          .join(" · ") || verify.current.url
      : undefined;
    const stats = [
      { label: "active", value: verify.active },
      { label: "expired", value: verify.expired },
      { label: "uncertain", value: verify.uncertain },
    ];
    if (verify.skipped) stats.push({ label: "skipped", value: verify.skipped });
    running.push({
      id: "verify",
      kind: "verify_run",
      startedAt: verify.startedAt,
      title:
        verify.scope === "selected"
          ? "Verifying selected jobs"
          : "Verifying inbox jobs",
      progress: { done: verify.checked, total: verify.total },
      stats,
      current,
    });
  }

  const autoFilter = getAutoFilterProgress();
  if (autoFilter) {
    running.push({
      id: "auto-filter",
      kind: "auto_filter_run",
      startedAt: autoFilter.startedAt,
      title:
        autoFilter.scope === "selected"
          ? "Auto-filtering selected jobs"
          : "Auto-filtering inbox jobs",
      progress: { done: autoFilter.done, total: autoFilter.total },
      stats: [
        { label: "→ filtered", value: autoFilter.movedReady },
        { label: "→ skip", value: autoFilter.movedSkip },
        { label: "left", value: autoFilter.left },
      ],
      current: autoFilter.current,
    });
  }

  const bulkRuns = getBulkRuns();
  for (const bulk of bulkRuns) {
    running.push({
      id: bulk.id,
      kind: bulk.kind,
      startedAt: bulk.startedAt,
      title: bulk.title,
      progress: bulk.progress,
      stats: bulk.stats || [],
      current: bulk.current,
    });
  }

  // Single-job evaluate (UI detail / MCP) uses workers. Skip when a client
  // bulk evaluate_run is already covering the batch progress to avoid dupes.
  const hasBulkEvaluate = bulkRuns.some((b) => b.kind === "evaluate_run");
  if (!hasBulkEvaluate) {
    for (const w of listRunningWorkers("evaluate")) {
      const label = jobLabelForId(w.jobId);
      running.push({
        id: `evaluate-${w.id}`,
        kind: "evaluate_run",
        startedAt: w.startedAt,
        title: label ? `Evaluating ${label}` : "Evaluating job",
        stats: [],
        current: w.phase || undefined,
      });
    }
  }

  const scan = getActiveScan();
  if (scan) {
    const session = getScanSession();
    const label = SCAN_TYPES[scan.scanType]?.label || scan.scanType;
    const lastLog = session?.logs?.length
      ? session.logs[session.logs.length - 1].line
      : undefined;
    running.push({
      id: "scan",
      kind: "scan_completed",
      startedAt: scan.startedAt,
      title: `${label} scan`,
      stats: [
        { label: "found", value: session?.found ?? 0 },
        { label: "new in inbox", value: session?.added ?? 0 },
      ],
      current: lastLog?.trim() || undefined,
    });
  }

  return running;
}
