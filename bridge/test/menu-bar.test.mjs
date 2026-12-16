import { after, beforeEach, afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { withTempDataRoot } from "./helpers.mjs";
import { ensureDataLayout } from "../paths.mjs";
import { getDb, insertScanRun, logActivity } from "../db.mjs";
import { menuBarStatus, enableDailyScanner } from "../menu-bar.mjs";
import { listSchedules, setScheduleEnabled, upsertSchedule, getSchedule } from "../schedules.mjs";
import { SCAN_TYPES, __setActiveScanForTests } from "../scan-runner.mjs";

describe("menu bar scanner controls and activity", () => {
  let ctx;
  beforeEach(async () => {
    ctx = await withTempDataRoot();
    await ensureDataLayout();
  });
  afterEach(async () => {
    __setActiveScanForTests(null);
    await ctx.cleanup();
  });

  it("shows every scanner, including never-run and unscheduled scanners", async () => {
    const status = await menuBarStatus();
    assert.deepEqual(status.scanners.map((s) => s.scanType), Object.keys(SCAN_TYPES));
    assert.equal(status.scanning, false);
    assert.deepEqual(status.running, []);
    assert.deepEqual(status.recent, []);
    assert.ok(status.scanners.every((s) => s.lastRun === "Last run: Never" && s.result === "No results yet"));
  });

  it("toggles only enabled, preserving advanced settings, history and the next run", async () => {
    const schedule = await upsertSchedule({ name: "ATS weekdays", scanType: "ats-full",
      intervalUnit: "weeks", intervalEvery: 2, weekdays: [1, 3], timezone: "America/Detroit",
      preferredTime: "10:30", options: { seeds: ["yc"], shuffle: true, limit: 125, liveness: true } });
    getDb().prepare("UPDATE scan_schedules SET last_status = ?, last_message = ?, last_run_at = ? WHERE id = ?")
      .run("error", "Connection refused", "2026-12-01T10:00:00Z", schedule.id);
    const before = await getSchedule(schedule.id);
    const paused = await setScheduleEnabled(schedule.id, false);
    const { updatedAt: _, ...actual } = paused;
    const { updatedAt: __, ...expected } = before;
    assert.deepEqual(actual, { ...expected, enabled: false });
    const status = await menuBarStatus();
    const scanner = status.scanners.find((s) => s.scanType === "ats-full");
    assert.match(scanner.result, /Failed.*Connection refused/);
    assert.equal(scanner.schedules[0].nextRun, "Next run: Paused");
    const resumed = await setScheduleEnabled(schedule.id, true);
    assert.equal(resumed.nextRunAt, schedule.nextRunAt);
    await assert.rejects(setScheduleEnabled(schedule.id, "false"), { status: 400 });
    await assert.rejects(setScheduleEnabled(99999, true), { status: 404 });
  });

  it("finds a rare scanner's last result beyond the latest 100 runs", async () => {
    insertScanRun({ timestamp: "2026-01-01T00:00:00Z", scanType: "hn", status: "completed", found: 7, added: 3 });
    for (let i = 0; i < 105; i++) insertScanRun({ timestamp: new Date(Date.UTC(2026, 2, 1, 0, i)).toISOString(),
      scanType: "portals", status: "completed", found: 0, added: 0 });
    const hn = (await menuBarStatus()).scanners.find((s) => s.scanType === "hn");
    assert.match(hn.result, /7 found · 3 new/);
    assert.doesNotMatch(hn.lastRun, /Never/);
  });

  it("shows live scanners and bounded recent activity, including failures", async () => {
    __setActiveScanForTests({ scanType: "freehire", startedAt: new Date().toISOString() });
    for (let i = 0; i < 10; i++) logActivity({ kind: "scan_completed", message: `Scan ${i} failed` });
    const status = await menuBarStatus();
    assert.equal(status.scanning, true);
    assert.equal(status.scanners.find((s) => s.scanType === "freehire").running, true);
    assert.equal(status.running[0].title, "freehire.me scan");
    assert.match(status.running[0].detail, /Started.*found/);
    assert.equal(status.recent.length, 8);
    assert.equal(status.recent[0].title, "Scan 9 failed");
  });

  it("creates a daily schedule only when explicitly enabled and reuses it", async () => {
    assert.equal((await listSchedules()).length, 0);
    const [first] = await enableDailyScanner("hn");
    const [second] = await enableDailyScanner("hn");
    assert.equal(first.id, second.id);
    assert.equal(first.intervalEvery, 24);
    assert.equal(first.enabled, true);
    assert.ok(Date.parse(first.nextRunAt) > Date.now() + 23 * 3600000);
    await assert.rejects(enableDailyScanner("unknown"), { status: 400 });
  });
});
