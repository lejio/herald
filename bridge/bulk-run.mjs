/**
 * In-memory registry for client- or server-driven bulk runs that should appear
 * in Activity → Running now (evaluate batch, bulk status, etc.).
 */

/** @type {Map<string, {
 *   id: string,
 *   kind: string,
 *   startedAt: string,
 *   title: string,
 *   progress: { done: number, total: number },
 *   stats: Array<{ label: string, value: number }>,
 *   current?: string,
 * }>} */
const runs = new Map();

function nowIso() {
  return new Date().toISOString();
}

/**
 * @param {{
 *   id: string,
 *   kind: string,
 *   title: string,
 *   total: number,
 *   stats?: Array<{ label: string, value: number }>,
 *   current?: string,
 * }} input
 */
export function startBulkRun(input) {
  const id = String(input.id || "").trim();
  if (!id) throw Object.assign(new Error("id required"), { status: 400 });
  const total = Math.max(0, Number(input.total) || 0);
  const entry = {
    id,
    kind: String(input.kind || "bulk_status"),
    startedAt: nowIso(),
    title: String(input.title || "Bulk run"),
    progress: { done: 0, total },
    stats: Array.isArray(input.stats) ? input.stats : [],
    current: input.current || undefined,
  };
  runs.set(id, entry);
  return entry;
}

/**
 * @param {string} id
 * @param {{
 *   done?: number,
 *   total?: number,
 *   current?: string | null,
 *   stats?: Array<{ label: string, value: number }>,
 *   title?: string,
 * }} patch
 */
export function updateBulkRun(id, patch = {}) {
  const entry = runs.get(String(id));
  if (!entry) return null;
  if (typeof patch.done === "number") {
    entry.progress.done = Math.max(0, patch.done);
  }
  if (typeof patch.total === "number") {
    entry.progress.total = Math.max(0, patch.total);
  }
  if (patch.current === null) entry.current = undefined;
  else if (typeof patch.current === "string") entry.current = patch.current;
  if (Array.isArray(patch.stats)) entry.stats = patch.stats;
  if (typeof patch.title === "string") entry.title = patch.title;
  return entry;
}

export function finishBulkRun(id) {
  const key = String(id);
  const entry = runs.get(key) || null;
  runs.delete(key);
  return entry;
}

export function getBulkRun(id) {
  return runs.get(String(id)) || null;
}

export function getBulkRuns() {
  return [...runs.values()];
}
