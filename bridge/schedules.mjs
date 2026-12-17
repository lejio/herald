import { getDb } from "./db.mjs";
import { ensureDataLayout } from "./paths.mjs";
import { getActiveScan, runScan } from "./scan-runner.mjs";

const INTERVAL_UNITS = new Set(["hours", "days", "weeks"]);
const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** @type {Promise<unknown> | null} */
let dueRunLock = null;
const PAUSE_KEY = "scheduled_scans_paused";

export async function scheduledScansPaused() {
  await ensureDataLayout();
  const row = getDb().prepare("SELECT value_json FROM settings_kv WHERE key = ?").get(PAUSE_KEY);
  return row?.value_json === "true";
}

export async function setScheduledScansPaused(paused) {
  if (typeof paused !== "boolean") throw Object.assign(new Error("paused must be a boolean"), { status: 400 });
  await ensureDataLayout();
  const db = getDb();
  const wasPaused = db.prepare("SELECT value_json FROM settings_kv WHERE key = ?").get(PAUSE_KEY)?.value_json === "true";
  if (wasPaused && !paused) {
    const now = nowIso();
    const missed = db.prepare(`SELECT * FROM scan_schedules
      WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at < ?`).all(now);
    for (const row of missed) skipMissedSlot(db, mapSchedule(row));
  }
  db.prepare(`INSERT INTO settings_kv (key, value_json) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`).run(PAUSE_KEY, JSON.stringify(paused));
  return paused;
}

function nowIso() {
  return new Date().toISOString();
}

function defaultTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function parseWeekdays(raw) {
  let list = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      list = ALL_WEEKDAYS;
    }
  }
  if (!Array.isArray(list) || !list.length) return [...ALL_WEEKDAYS];
  const cleaned = [
    ...new Set(
      list
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
    ),
  ].sort((a, b) => a - b);
  return cleaned.length ? cleaned : [...ALL_WEEKDAYS];
}

function parsePreferredTime(raw) {
  if (raw == null || raw === "") return null;
  const m = String(raw).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return null;
  if (!Number.isInteger(minute) || minute < 0 || minute > 59) return null;
  return {
    hour,
    minute,
    label: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

function normalizeIntervalUnit(raw) {
  const unit = String(raw || "hours").toLowerCase();
  return INTERVAL_UNITS.has(unit) ? unit : "hours";
}

function zonedParts(date, timeZone) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(date).map((p) => [p.type, p.value]),
  );
  const weekdayMap = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: weekdayMap[parts.weekday] ?? 0,
  };
}

/**
 * Convert a wall-clock date/time in `timeZone` to a UTC Date.
 * Iterates to absorb DST gaps/overlaps.
 */
function zonedWallTimeToUtc(
  { year, month, day, hour = 0, minute = 0, second = 0 },
  timeZone,
) {
  let guess = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let i = 0; i < 3; i++) {
    const parts = zonedParts(new Date(guess), timeZone);
    const asUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const desired = Date.UTC(year, month - 1, day, hour, minute, second);
    guess += desired - asUtc;
  }
  return new Date(guess);
}

function addCalendarDays(parts, days) {
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return {
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  };
}

/**
 * Compute the next run instant for an interval + preferred local time schedule.
 * @param {{
 *   fromIso?: string | null,
 *   nowIso?: string | null,
 *   intervalUnit?: string,
 *   intervalEvery?: number,
 *   preferredTime?: string | null,
 *   weekdays?: number[] | string | null,
 *   timezone?: string | null,
 *   afterIso?: string | null,
 * }} input
 */
export function computeNextRun(input = {}) {
  const unit = normalizeIntervalUnit(input.intervalUnit);
  const every = Math.max(1, Math.floor(Number(input.intervalEvery) || 1));
  const timeZone = input.timezone || defaultTimezone();
  const nowMs = Date.parse(input.nowIso || nowIso());
  const afterMs = Date.parse(
    input.afterIso || input.fromIso || input.nowIso || nowIso(),
  );
  const anchorMs = Number.isFinite(afterMs) ? afterMs : nowMs;
  const notBefore = Math.max(
    Number.isFinite(nowMs) ? nowMs : Date.now(),
    anchorMs,
  );

  if (unit === "hours") {
    // For create (no from), schedule the first run after `every` hours from now.
    // For post-run, `afterIso` is last_run_at so we add from there.
    const base = input.fromIso || input.afterIso ? anchorMs : notBefore;
    return new Date(base + every * 3600000).toISOString();
  }

  const preferred = parsePreferredTime(input.preferredTime) || {
    hour: 9,
    minute: 0,
    label: "09:00",
  };
  const weekdays = new Set(parseWeekdays(input.weekdays));
  const startParts = zonedParts(new Date(notBefore), timeZone);
  const dayParts = {
    year: startParts.year,
    month: startParts.month,
    day: startParts.day,
  };

  // Days: next preferred-time at least `every` calendar days after the anchor.
  // Weeks: next selected weekday at preferred-time; every>1 adds a minimum
  // gap of every*7 days after a completed run (every=1 = each selected weekday).
  let minDayDelta = 0;
  if (input.fromIso || input.afterIso) {
    if (unit === "days") minDayDelta = every;
    else if (unit === "weeks" && every > 1) minDayDelta = every * 7;
  }

  for (let offset = 0; offset < 400; offset++) {
    const candidateDay = addCalendarDays(dayParts, offset);
    const candidate = zonedWallTimeToUtc(
      {
        ...candidateDay,
        hour: preferred.hour,
        minute: preferred.minute,
        second: 0,
      },
      timeZone,
    );
    const candidateMs = candidate.getTime();
    if (candidateMs <= notBefore) continue;

    const parts = zonedParts(candidate, timeZone);
    if (unit === "weeks" && !weekdays.has(parts.weekday)) continue;

    if (minDayDelta > 0) {
      const anchorParts = zonedParts(new Date(anchorMs), timeZone);
      const anchorDay = Date.UTC(
        anchorParts.year,
        anchorParts.month - 1,
        anchorParts.day,
      );
      const candDay = Date.UTC(parts.year, parts.month - 1, parts.day);
      const dayDelta = Math.round((candDay - anchorDay) / 86400000);
      if (dayDelta < minDayDelta) continue;
    }

    return candidate.toISOString();
  }

  return new Date(notBefore + Math.max(every, 1) * 86400000).toISOString();
}

function mapSchedule(row) {
  let options = {};
  try {
    options = JSON.parse(row.options_json || "{}");
  } catch {
    options = {};
  }
  const intervalUnit = normalizeIntervalUnit(row.interval_unit || "hours");
  const intervalEvery = Math.max(
    1,
    Number(row.interval_every) || Number(row.cadence_hours) || 24,
  );
  const weekdays = parseWeekdays(row.weekdays_json);
  const preferred = parsePreferredTime(row.preferred_time);
  const timezone = row.timezone || defaultTimezone();
  const cadenceHours =
    intervalUnit === "hours"
      ? intervalEvery
      : intervalUnit === "days"
        ? intervalEvery * 24
        : intervalEvery * 24 * 7;

  return {
    id: row.id,
    name: row.name || "",
    enabled: Boolean(row.enabled),
    cadenceHours,
    intervalUnit,
    intervalEvery,
    preferredTime: preferred?.label || row.preferred_time || null,
    weekdays,
    timezone,
    scanType: row.scan_type || "portals",
    options,
    lastRunAt: row.last_run_at || null,
    nextRunAt: row.next_run_at || null,
    lastStatus: row.last_status || null,
    lastMessage: row.last_message || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeOptions(input = {}, scanType = "portals") {
  const src =
    input.options && typeof input.options === "object" ? input.options : input;
  const options = {};
  if (src.since != null && src.since !== "") options.since = src.since;
  if (scanType === "freehire") {
    for (const key of [
      "q",
      "q_fields",
      "category",
      "skills",
      "countries",
      "regions",
      "cities",
      "work_mode",
      "seniority",
      "employment_type",
      "sort",
      "order",
      "limit",
      "offset",
      "posted_within_days",
      "salary_min",
      "salary_max",
      "salary_currency",
    ]) {
      if (src[key] != null && src[key] !== "") options[key] = src[key];
    }
    // Empty strings are explicit overrides of Settings → freehire defaults.
    for (const key of ["q", "countries", "work_mode", "seniority"]) {
      if (src[key] === "") options[key] = "";
    }
    if (src.hide_seen === true || src.hide_seen === "true" || src.hideSeen === true) {
      options.hide_seen = true;
    }
  }
  if (scanType === "ats-full") {
    if (src.limit != null && src.limit !== "") options.limit = Number(src.limit);
    if (src.shuffle != null) options.shuffle = Boolean(src.shuffle);
    if (Array.isArray(src.seeds) && src.seeds.length) {
      options.seeds = src.seeds.map((s) => String(s));
    }
    if (src.liveness != null) options.liveness = Boolean(src.liveness);
  }
  if (scanType === "portals") {
    if (src.verify != null) options.verify = Boolean(src.verify);
    else if (src.liveness != null) options.verify = Boolean(src.liveness);
  }
  // Preserve advanced flags if present.
  for (const key of [
    "company",
    "postedAfter",
    "postedBefore",
    "headedFallback",
    "throttle",
    "includeBlacklisted",
    "rediscover404",
    "quiet",
  ]) {
    if (src[key] != null && src[key] !== "") options[key] = src[key];
  }
  return options;
}

export async function listSchedules() {
  await ensureDataLayout();
  const rows = getDb()
    .prepare(`SELECT * FROM scan_schedules ORDER BY id ASC`)
    .all();
  return rows.map(mapSchedule);
}

export async function getSchedule(id) {
  await ensureDataLayout();
  const row = getDb()
    .prepare(`SELECT * FROM scan_schedules WHERE id = ?`)
    .get(id);
  return row ? mapSchedule(row) : null;
}

export async function upsertSchedule(input = {}) {
  await ensureDataLayout();
  const db = getDb();
  const ts = nowIso();
  const scanType = input.scanType || "portals";
  const intervalUnit = normalizeIntervalUnit(
    input.intervalUnit || (input.cadenceHours ? "hours" : "hours"),
  );
  const intervalEvery = Math.max(
    1,
    Math.floor(
      Number(
        input.intervalEvery ??
          (intervalUnit === "hours" ? input.cadenceHours : null) ??
          24,
      ) || 24,
    ),
  );
  const preferred = parsePreferredTime(input.preferredTime);
  const preferredTime =
    preferred?.label ||
    (intervalUnit === "hours" ? null : "09:00");
  const weekdays = parseWeekdays(input.weekdays);
  const timezone = String(input.timezone || defaultTimezone());
  const options = normalizeOptions(input, scanType);
  const cadenceHours =
    intervalUnit === "hours"
      ? intervalEvery
      : intervalUnit === "days"
        ? intervalEvery * 24
        : intervalEvery * 24 * 7;
  const name = String(
    input.name ||
      `${scanType} every ${intervalEvery}${intervalUnit === "hours" ? "h" : intervalUnit === "days" ? "d" : "w"}`,
  );

  const next =
    input.nextRunAt ||
    computeNextRun({
      intervalUnit,
      intervalEvery,
      preferredTime,
      weekdays,
      timezone,
      nowIso: ts,
    });

  if (input.id) {
    const existing = db
      .prepare(`SELECT * FROM scan_schedules WHERE id = ?`)
      .get(input.id);
    if (!existing) throw new Error("Schedule not found");
    db.prepare(
      `UPDATE scan_schedules SET
        name = ?, enabled = ?, cadence_hours = ?, interval_unit = ?, interval_every = ?,
        preferred_time = ?, weekdays_json = ?, timezone = ?,
        scan_type = ?, options_json = ?, next_run_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      name,
      input.enabled === false ? 0 : 1,
      cadenceHours,
      intervalUnit,
      intervalEvery,
      preferredTime,
      JSON.stringify(weekdays),
      timezone,
      scanType,
      JSON.stringify(options),
      next,
      ts,
      input.id,
    );
    return mapSchedule(
      db.prepare(`SELECT * FROM scan_schedules WHERE id = ?`).get(input.id),
    );
  }

  const info = db
    .prepare(
      `INSERT INTO scan_schedules
        (name, enabled, cadence_hours, interval_unit, interval_every, preferred_time,
         weekdays_json, timezone, scan_type, options_json, next_run_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      name,
      input.enabled === false ? 0 : 1,
      cadenceHours,
      intervalUnit,
      intervalEvery,
      preferredTime,
      JSON.stringify(weekdays),
      timezone,
      scanType,
      JSON.stringify(options),
      next,
      ts,
      ts,
    );
  return mapSchedule(
    db.prepare(`SELECT * FROM scan_schedules WHERE id = ?`).get(
      Number(info.lastInsertRowid),
    ),
  );
}

/** Change only the enabled flag; preserve options, history and the next slot. */
export async function setScheduleEnabled(id, enabled) {
  if (typeof enabled !== "boolean") {
    throw Object.assign(new Error("enabled must be a boolean"), { status: 400 });
  }
  await ensureDataLayout();
  const db = getDb();
  const result = db.prepare(`UPDATE scan_schedules SET enabled = ?, updated_at = ? WHERE id = ?`)
    .run(enabled ? 1 : 0, nowIso(), id);
  if (!result.changes) throw Object.assign(new Error("Schedule not found"), { status: 404 });
  return getSchedule(id);
}

export async function deleteSchedule(id) {
  await ensureDataLayout();
  getDb().prepare(`DELETE FROM scan_schedules WHERE id = ?`).run(id);
  return { ok: true };
}

function markScheduleResult(db, schedule, { ok, message }) {
  const ts = nowIso();
  const next = computeNextRun({
    fromIso: ts,
    afterIso: ts,
    intervalUnit: schedule.intervalUnit,
    intervalEvery: schedule.intervalEvery,
    preferredTime: schedule.preferredTime,
    weekdays: schedule.weekdays,
    timezone: schedule.timezone,
    nowIso: ts,
  });
  db.prepare(
    `UPDATE scan_schedules SET
      last_run_at = ?, next_run_at = ?, last_status = ?, last_message = ?, updated_at = ?
     WHERE id = ?`,
  ).run(ts, next, ok ? "ok" : "error", message, ts, schedule.id);
  return next;
}

/**
 * Next slot strictly after `nowMs`, stepping forward from the missed slot so
 * the schedule's own grid (interval / preferred time / weekdays) is preserved.
 * Missed slots are skipped, never replayed.
 */
function nextSlotAfter(schedule, nowMs) {
  const base = {
    intervalUnit: schedule.intervalUnit,
    intervalEvery: schedule.intervalEvery,
    preferredTime: schedule.preferredTime,
    weekdays: schedule.weekdays,
    timezone: schedule.timezone,
  };
  let slot = schedule.nextRunAt;
  for (let i = 0; i < 5000 && Number.isFinite(Date.parse(slot)); i++) {
    if (Date.parse(slot) > nowMs) return slot;
    slot = computeNextRun({
      ...base,
      fromIso: slot,
      afterIso: slot,
      nowIso: slot,
    });
  }
  return computeNextRun({ ...base, nowIso: new Date(nowMs).toISOString() });
}

/**
 * Move a schedule past a missed slot without running it. last_run_at and
 * last_status are left alone; only next_run_at and a note change.
 */
function skipMissedSlot(db, schedule) {
  const ts = nowIso();
  const next = nextSlotAfter(schedule, Date.parse(ts));
  db.prepare(
    `UPDATE scan_schedules SET next_run_at = ?, last_message = ?, updated_at = ? WHERE id = ?`,
  ).run(next, `Skipped missed slot ${schedule.nextRunAt} (app was offline)`, ts, schedule.id);
  return next;
}

async function executeSchedule(schedule, { onLine } = {}) {
  const db = getDb();
  if (getActiveScan()) {
    return {
      id: schedule.id,
      ok: false,
      skipped: true,
      reason: "A scan is already running",
    };
  }

  try {
    const result = await runScan({
      scanType: schedule.scanType,
      ...schedule.options,
      dryRun: false,
      json: true,
      onLine,
    });
    const ok = result.exitCode === 0;
    const receipt = result.receipt || {};
    const found = receipt.found ?? receipt.postingsKept ?? receipt.matched;
    const added = receipt.added ?? receipt.new_added;
    const message = [
      `exit ${result.exitCode}`,
      found != null ? `${found} found` : null,
      added != null ? `${added} new in inbox` : null,
    ].filter(Boolean).join(" · ");
    markScheduleResult(db, schedule, { ok, message });
    return { id: schedule.id, ok, exitCode: result.exitCode };
  } catch (err) {
    const message = err?.message || String(err);
    // If overlap threw mid-flight, still advance unless it was the active-scan guard.
    if (/already running/i.test(message)) {
      return { id: schedule.id, ok: false, skipped: true, reason: message };
    }
    markScheduleResult(db, schedule, { ok: false, message });
    return { id: schedule.id, ok: false, error: message };
  }
}

export async function runSchedule(id, { onLine } = {}) {
  await ensureDataLayout();
  const schedule = await getSchedule(id);
  if (!schedule) throw new Error("Schedule not found");
  return executeSchedule(schedule, { onLine });
}

/**
 * Run schedules that are due.
 *
 * `skipMissedBefore` (ms epoch): slots due before this instant are treated as
 * missed (the app was offline/asleep) and are skipped, not run; the schedule
 * just advances to its next future slot. Slots due after it run normally.
 */
export async function runDueSchedules({ onLine, skipMissedBefore = null } = {}) {
  if (dueRunLock) {
    await dueRunLock.catch(() => {});
    return { ran: 0, results: [], skipped: true, reason: "already running due pass" };
  }

  let resolveLock;
  dueRunLock = new Promise((resolve) => {
    resolveLock = resolve;
  });

  try {
    await ensureDataLayout();
    if (await scheduledScansPaused()) {
      return { ran: 0, results: [], skipped: true, reason: "Scheduled scans paused" };
    }
    const db = getDb();
    const now = nowIso();
    const due = db
      .prepare(
        `SELECT * FROM scan_schedules
         WHERE enabled = 1
           AND (next_run_at IS NULL OR next_run_at <= ?)
         ORDER BY id ASC`,
      )
      .all(now);

    const results = [];
    for (const row of due) {
      if (await scheduledScansPaused()) break;
      const schedule = mapSchedule(row);
      const dueMs = Date.parse(schedule.nextRunAt || "");
      if (
        skipMissedBefore != null &&
        Number.isFinite(dueMs) &&
        dueMs < skipMissedBefore
      ) {
        const next = skipMissedSlot(db, schedule);
        results.push({
          id: schedule.id,
          ok: true,
          skipped: true,
          missed: true,
          reason: `missed slot ${schedule.nextRunAt}; next ${next}`,
        });
        continue;
      }
      if (getActiveScan()) {
        results.push({
          id: schedule.id,
          ok: false,
          skipped: true,
          reason: "A scan is already running",
        });
        // Leave next_run_at unchanged so the poller retries.
        continue;
      }
      const result = await executeSchedule(schedule, { onLine });
      results.push(result);
    }
    return {
      ran: results.filter((r) => !r.skipped).length,
      results,
    };
  } finally {
    resolveLock?.();
    dueRunLock = null;
  }
}

/**
 * Start the in-process due-schedule poller.
 *
 * Slots that passed while the app was closed (or the machine asleep) are NOT
 * run: on startup, and after a detected sleep gap, past-due slots are skipped
 * and each schedule resumes at its next future slot. Slots that come due while
 * the app is running (including ones deferred because a scan was active) run
 * normally.
 *
 * @param {{ intervalMs?: number, onResult?: (r: unknown) => void, onError?: (e: unknown) => void }} [opts]
 * @returns {() => void} stop function
 */
export function startSchedulePoller({
  intervalMs = 60 * 1000,
  shouldRun = () => true,
  onResult,
  onError,
} = {}) {
  let lastTickMs = null;
  const tick = () => {
    if (!shouldRun()) {
      lastTickMs = null;
      return;
    }
    if (getDb().prepare("SELECT value_json FROM settings_kv WHERE key = ?").get(PAUSE_KEY)?.value_json === "true") {
      lastTickMs = null;
      return;
    }
    const nowMs = Date.now();
    // First tick (app just started) or a long gap since the last tick (sleep).
    const resumed = lastTickMs == null || nowMs - lastTickMs > intervalMs * 3;
    lastTickMs = nowMs;
    return runDueSchedules({ skipMissedBefore: resumed ? nowMs : null })
      .then((r) => {
        if (r?.ran || r?.results?.some((x) => x.missed)) onResult?.(r);
      })
      .catch((e) => onError?.(e));
  };

  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();
  return () => clearInterval(timer);
}

export function isSchedulePassRunning() {
  return Boolean(dueRunLock);
}
