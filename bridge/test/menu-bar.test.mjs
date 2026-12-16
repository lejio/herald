import { after, beforeEach, afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { withTempDataRoot } from "./helpers.mjs";
import { ensureDataLayout } from "../paths.mjs";
import { getDb } from "../db.mjs";
import { menuBarStatus, enableDailyScanner } from "../menu-bar.mjs";
import { listSchedules, setScheduleEnabled, setScheduledScansPaused, upsertSchedule, getSchedule } from "../schedules.mjs";
import { __setActiveScanForTests } from "../scan-runner.mjs";

describe("menu bar schedules and activity", () => {
  let ctx;
  beforeEach(async () => {
    ctx = await withTempDataRoot();
    await ensureDataLayout();
  });
  afterEach(async () => {
    __setActiveScanForTests(null);
    await ctx.cleanup();
  });

  it("shows a compact status without schedule or activity rows", async () => {
    const status = await menuBarStatus();
    assert.equal("schedules" in status, false);
    assert.equal(status.scanning, false);
    assert.equal(status.scansPaused, false);
    assert.equal("recent" in status, false);
  });

  it("reflects the shared pause state", async () => {
    await setScheduledScansPaused(true);
    assert.equal((await menuBarStatus()).scansPaused, true);
  });

  it("toggles only enabled, preserving advanced settings, history and the next run", async () => {
    const schedule = await upsertSchedule({ name: "ATS weekdays", scanType: "ats-full",
      intervalUnit: "weeks", intervalEvery: 2, weekdays: [1, 3], timezone: "America/Detroit",
      preferredTime: "10:30", options: { seeds: ["yc"], shuffle: true, limit: 125, liveness: true } });
    const before = await getSchedule(schedule.id);
    const paused = await setScheduleEnabled(schedule.id, false);
    const { updatedAt: _, ...actual } = paused;
    const { updatedAt: __, ...expected } = before;
    assert.deepEqual(actual, { ...expected, enabled: false });
    assert.equal((await menuBarStatus()).scansPaused, false);
    const resumed = await setScheduleEnabled(schedule.id, true);
    assert.equal(resumed.nextRunAt, schedule.nextRunAt);
    await assert.rejects(setScheduleEnabled(schedule.id, "false"), { status: 400 });
    await assert.rejects(setScheduleEnabled(99999, true), { status: 404 });
  });

  it("counts only inbox jobs, excluding the evaluate queue", async () => {
    const db = getDb();
    const insert = db.prepare("INSERT INTO inbox_jobs (url, company, role, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)");
    const now = new Date().toISOString();
    insert.run("https://example.com/one", "Example", "One", "inbox", now, now);
    insert.run("https://example.com/two", "Example", "Two", "evaluate", now, now);
    __setActiveScanForTests({ scanType: "freehire", startedAt: new Date().toISOString() });
    const status = await menuBarStatus();
    assert.equal(status.inbox, 1);
    assert.equal(status.scanning, true);
    assert.equal("recent" in status, false);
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
