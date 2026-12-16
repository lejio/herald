import { jobStatusCounts } from "./db.mjs";
import { ensureDataLayout } from "./paths.mjs";
import { isOnboardingCompleted } from "./profile.mjs";
import { SCAN_TYPES, getActiveScan } from "./scan-runner.mjs";
import { listSchedules, scheduledScansPaused, upsertSchedule } from "./schedules.mjs";

export async function menuBarStatus() {
  await ensureDataLayout();
  const counts = jobStatusCounts();
  const active = getActiveScan();
  const scansPaused = await scheduledScansPaused();
  return { inbox: counts.inbox, ready: isOnboardingCompleted() ? counts.ready : 0,
    scanning: Boolean(active), scansPaused };
}

// Kept for the bridge API used by older clients; the native menu only exposes
// schedules that already exist and never calls this create path.
export async function enableDailyScanner(scanType) {
  if (!Object.hasOwn(SCAN_TYPES, scanType)) {
    throw Object.assign(new Error("Unknown scanner"), { status: 400 });
  }
  const existing = (await listSchedules()).filter((s) => s.scanType === scanType);
  if (existing.length) return existing;
  return [await upsertSchedule({ scanType, name: `${SCAN_TYPES[scanType].label} daily`,
    intervalUnit: "hours", intervalEvery: 24, enabled: true })];
}
