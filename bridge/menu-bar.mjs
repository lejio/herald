import { getDb, jobStatusCounts, listActivity } from "./db.mjs";
import { ensureDataLayout } from "./paths.mjs";
import { isOnboardingCompleted } from "./profile.mjs";
import { SCAN_TYPES, getActiveScan } from "./scan-runner.mjs";
import { listRunningActivities } from "./running.mjs";
import { listSchedules, upsertSchedule } from "./schedules.mjs";

function time(value) {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unknown" : date.toLocaleString([], {
    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
    timeZoneName: "short",
  });
}

export async function menuBarStatus() {
  await ensureDataLayout();
  const counts = jobStatusCounts();
  const schedules = await listSchedules();
  const active = getActiveScan();
  const scanners = Object.entries(SCAN_TYPES).map(([scanType, { label }]) => {
    // Query each type directly so frequent scans cannot hide a rarer scanner's last run.
    const row = getDb().prepare(`SELECT timestamp, status, payload_json FROM scan_runs
      WHERE json_valid(payload_json) AND json_extract(payload_json, '$.scanType') = ?
      ORDER BY timestamp DESC, id DESC LIMIT 1`).get(scanType);
    const run = row ? JSON.parse(row.payload_json) : null;
    const saved = schedules.filter((s) => s.scanType === scanType);
    const latestSchedule = saved.filter((s) => s.lastRunAt)
      .sort((a, b) => b.lastRunAt.localeCompare(a.lastRunAt))[0];
    const useSchedule = latestSchedule && (!row || latestSchedule.lastRunAt > row.timestamp);
    const lastRunAt = useSchedule ? latestSchedule.lastRunAt : row?.timestamp;
    const result = useSchedule
      ? `${latestSchedule.lastStatus === "ok" ? "Completed" : "Failed"} · ${latestSchedule.lastMessage || "No details"}`
      : row ? `${row.status} · ${run.found ?? run.receipt?.found ?? 0} found · ${run.added ?? run.new_added ?? 0} new${run.error ? ` · ${run.error}` : ""}`
      : "No results yet";
    return {
      scanType, label, running: active?.scanType === scanType,
      lastRun: `Last run: ${time(lastRunAt)}`, result,
      schedules: saved.map((s) => ({
        id: s.id, name: s.name, enabled: s.enabled,
        lastRun: `Last run: ${time(s.lastRunAt)}`,
        result: s.lastStatus ? `${s.lastStatus === "ok" ? "Completed" : "Failed"} · ${s.lastMessage || "No details"}` : "No results yet",
        nextRun: s.enabled ? `Next run: ${s.nextRunAt ? time(s.nextRunAt) : "Due now"}` : "Next run: Paused",
      })),
    };
  });
  const running = listRunningActivities().map((entry) => ({
    title: entry.title,
    detail: [
      `Started ${time(entry.startedAt)}`,
      entry.progress ? `${entry.progress.done}/${entry.progress.total}` : null,
      ...entry.stats.map((s) => `${s.value} ${s.label}`),
      entry.current,
    ].filter(Boolean).join(" · "),
  }));
  const recent = listActivity({ limit: 8 }).entries.map((entry) => ({
    title: entry.message || entry.title || entry.kind,
    detail: time(entry.ts),
  }));
  return { inbox: counts.inbox, ready: isOnboardingCompleted() ? counts.ready : 0,
    scanning: Boolean(active), scanners, running, recent };
}

// Enabling an unscheduled scanner is explicitly labelled "daily" in the menu.
// Reuse an existing schedule if another client created one since the last poll.
export async function enableDailyScanner(scanType) {
  if (!Object.hasOwn(SCAN_TYPES, scanType)) {
    throw Object.assign(new Error("Unknown scanner"), { status: 400 });
  }
  const existing = (await listSchedules()).filter((s) => s.scanType === scanType);
  if (existing.length) return existing;
  return [await upsertSchedule({ scanType, name: `${SCAN_TYPES[scanType].label} daily`,
    intervalUnit: "hours", intervalEvery: 24, enabled: true })];
}
