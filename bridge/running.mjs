import { getVerifyProgress } from "./inbox.mjs";
import { SCAN_TYPES, getActiveScan, getScanSession } from "./scan-runner.mjs";

/**
 * Activities that are in flight right now, with live progress. These are not
 * in the activity log yet (entries are written on completion).
 *
 * @returns {Array<{
 *   id: string,
 *   kind: 'verify_run' | 'scan_completed',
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
