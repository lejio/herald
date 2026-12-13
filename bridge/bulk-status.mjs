/**
 * Sequential bulk job status moves with running progress + summary activity.
 */

import { JOB_STATUSES, listInboxJobs, logActivity, setJobStatus } from "./db.mjs";
import {
  finishBulkRun,
  startBulkRun,
  updateBulkRun,
} from "./bulk-run.mjs";

function jobLabel(job) {
  return [job.role, job.company].filter(Boolean).join(" · ") || job.url || `job ${job.id}`;
}

/**
 * @param {{
 *   ids: number[],
 *   status: string,
 *   force?: boolean,
 *   note?: string,
 *   onLine?: (stream: string, line: string) => void,
 *   runId?: string,
 * }} input
 */
export async function bulkSetJobStatus(input = {}) {
  const status = String(input.status || "");
  if (!JOB_STATUSES.includes(status)) {
    const err = new Error(`Invalid status: ${status}`);
    err.status = 400;
    throw err;
  }
  const ids = (Array.isArray(input.ids) ? input.ids : [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id));
  if (!ids.length) {
    const err = new Error("ids required");
    err.status = 400;
    throw err;
  }

  const byId = new Map(
    listInboxJobs({ includeDone: true })
      .filter((j) => j.id != null)
      .map((j) => [j.id, j]),
  );

  const runId = String(input.runId || `bulk-status-${Date.now()}`);
  startBulkRun({
    id: runId,
    kind: "bulk_status",
    title: `Moving ${ids.length} job(s) to ${status}`,
    total: ids.length,
    stats: [
      { label: "ok", value: 0 },
      { label: "errors", value: 0 },
    ],
  });

  const results = [];
  let ok = 0;
  let errors = 0;

  try {
    input.onLine?.("stdout", `Moving ${ids.length} job(s) → ${status}…`);
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      const job = byId.get(id);
      const label = job ? jobLabel(job) : `job ${id}`;
      updateBulkRun(runId, {
        done: i,
        current: label,
        stats: [
          { label: "ok", value: ok },
          { label: "errors", value: errors },
        ],
      });
      try {
        if (!job) throw new Error("Job not found");
        await setJobStatus(id, status, {
          force: input.force === true,
          note: input.note,
        });
        ok += 1;
        results.push({ id, ok: true, label });
        input.onLine?.("stdout", `${i + 1}/${ids.length} ${label}: → ${status}`);
      } catch (err) {
        errors += 1;
        const message = err?.message || String(err);
        results.push({ id, ok: false, label, error: message });
        input.onLine?.("stderr", `${i + 1}/${ids.length} ${label}: ${message}`);
      }
      updateBulkRun(runId, {
        done: i + 1,
        current: label,
        stats: [
          { label: "ok", value: ok },
          { label: "errors", value: errors },
        ],
      });
    }

    const message =
      errors > 0
        ? `Moved ${ok}/${ids.length} jobs to ${status} (${errors} error${errors === 1 ? "" : "s"})`
        : `Moved ${ok} job${ok === 1 ? "" : "s"} to ${status}`;
    logActivity({
      kind: "bulk_status",
      message,
      details: { status, ok, errors, total: ids.length, ids },
    });
    input.onLine?.("stdout", message);

    return { status, ok, errors, total: ids.length, results };
  } finally {
    finishBulkRun(runId);
  }
}
