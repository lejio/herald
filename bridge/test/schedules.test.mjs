import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { withTempDataRoot } from "./helpers.mjs";
import { getDb, openDatabase } from "../db.mjs";
import {
  computeNextRun,
  listSchedules,
  upsertSchedule,
  runDueSchedules,
  scheduledScansPaused,
  setScheduledScansPaused,
} from "../schedules.mjs";
import { __setActiveScanForTests } from "../scan-runner.mjs";

describe("computeNextRun", () => {
  it("adds hours from the anchor", () => {
    const next = computeNextRun({
      fromIso: "2026-03-09T10:00:00.000Z",
      afterIso: "2026-03-09T10:00:00.000Z",
      nowIso: "2026-03-09T10:00:00.000Z",
      intervalUnit: "hours",
      intervalEvery: 6,
      timezone: "UTC",
    });
    assert.equal(next, "2026-03-09T16:00:00.000Z");
  });

  it("snaps daily schedules to preferred local time", () => {
    const next = computeNextRun({
      nowIso: "2026-03-09T15:30:00.000Z",
      intervalUnit: "days",
      intervalEvery: 1,
      preferredTime: "09:00",
      timezone: "UTC",
    });
    assert.equal(next, "2026-03-10T09:00:00.000Z");
  });

  it("advances daily by interval_every after a run", () => {
    const next = computeNextRun({
      fromIso: "2026-03-09T09:00:00.000Z",
      afterIso: "2026-03-09T09:00:00.000Z",
      nowIso: "2026-03-09T09:05:00.000Z",
      intervalUnit: "days",
      intervalEvery: 2,
      preferredTime: "09:00",
      timezone: "UTC",
    });
    assert.equal(next, "2026-03-11T09:00:00.000Z");
  });

  it("picks the next future slot after a late run", () => {
    // Daily 09:00 schedule ran late on Mar 9 10:30; next slot is Mar 10 09:00.
    const ran = "2026-03-09T10:30:00.000Z";
    const next = computeNextRun({
      fromIso: ran,
      afterIso: ran,
      nowIso: ran,
      intervalUnit: "days",
      intervalEvery: 1,
      preferredTime: "09:00",
      timezone: "UTC",
    });
    assert.equal(next, "2026-03-10T09:00:00.000Z");
  });

  it("picks the next matching weekday for weekly schedules", () => {
    // Monday 12:00 UTC → next Wednesday 09:00
    const next = computeNextRun({
      nowIso: "2026-03-09T12:00:00.000Z",
      intervalUnit: "weeks",
      intervalEvery: 1,
      preferredTime: "09:00",
      weekdays: [3],
      timezone: "UTC",
    });
    assert.equal(next, "2026-03-11T09:00:00.000Z");
  });
});

describe("scheduled scan pause", () => {
  let ctx;
  beforeEach(async () => {
    ctx = await withTempDataRoot();
  });
  after(async () => {
    await ctx?.cleanup();
  });

  it("blocks due passes without disabling saved schedules", async () => {
    const schedule = await upsertSchedule({ scanType: "portals", intervalEvery: 1 });
    assert.equal(await scheduledScansPaused(), false);
    assert.equal(await setScheduledScansPaused(true), true);
    const result = await runDueSchedules();
    assert.equal(result.ran, 0);
    assert.equal(result.reason, "Scheduled scans paused");
    assert.equal((await listSchedules())[0].enabled, schedule.enabled);
    getDb().prepare("UPDATE scan_schedules SET next_run_at = ? WHERE id = ?")
      .run("2020-01-01T00:00:00.000Z", schedule.id);
    assert.equal(await setScheduledScansPaused(false), false);
    assert.equal(await scheduledScansPaused(), false);
    assert.ok(Date.parse((await listSchedules())[0].nextRunAt) > Date.now());
  });
});

describe("scan_schedules persistence + due runner", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let ctx;

  before(async () => {
    ctx = await withTempDataRoot();
    await openDatabase();
  });

  after(async () => {
    __setActiveScanForTests(null);
    await ctx.cleanup();
  });

  beforeEach(() => {
    __setActiveScanForTests(null);
  });

  it("stores Scan-now style options on upsert", async () => {
    const schedule = await upsertSchedule({
      name: "ATS mornings",
      intervalUnit: "days",
      intervalEvery: 1,
      preferredTime: "08:30",
      timezone: "UTC",
      scanType: "ats-full",
      options: {
        since: 14,
        limit: 200,
        shuffle: true,
        seeds: ["yc", "a16z"],
        liveness: true,
      },
    });

    assert.equal(schedule.intervalUnit, "days");
    assert.equal(schedule.intervalEvery, 1);
    assert.equal(schedule.preferredTime, "08:30");
    assert.equal(schedule.scanType, "ats-full");
    assert.equal(schedule.options.since, 14);
    assert.equal(schedule.options.limit, 200);
    assert.equal(schedule.options.shuffle, true);
    assert.deepEqual(schedule.options.seeds, ["yc", "a16z"]);
    assert.equal(schedule.options.liveness, true);
    assert.ok(schedule.nextRunAt);

    const listed = await listSchedules();
    const found = listed.find((s) => s.id === schedule.id);
    assert.ok(found);
    assert.equal(found.options.limit, 200);
    assert.equal(found.options.liveness, true);
  });

  it("stores freehire query options on upsert", async () => {
    const schedule = await upsertSchedule({
      name: "Freehire mornings",
      intervalUnit: "hours",
      intervalEvery: 12,
      scanType: "freehire",
      options: {
        q: "software engineer",
        category: "software_engineering,backend",
        skills: "go",
        countries: "US",
        seniority: "",
        sort: "posted_at",
        order: "desc",
        offset: 100,
        hide_seen: true,
        salary_min: 85000,
        salary_max: 300000,
        salary_currency: "USD",
        limit: 100,
        posted_within_days: 7,
      },
    });
    assert.equal(schedule.options.q, "software engineer");
    assert.equal(schedule.options.category, "software_engineering,backend");
    assert.equal(schedule.options.skills, "go");
    assert.equal(schedule.options.sort, "posted_at");
    assert.equal(schedule.options.offset, 100);
    assert.equal(schedule.options.hide_seen, true);
    assert.equal(schedule.options.salary_min, 85000);
    assert.equal(schedule.options.salary_max, 300000);
    assert.equal(schedule.options.salary_currency, "USD");
    assert.equal(schedule.options.seniority, "");
    assert.equal(schedule.options.limit, 100);
  });

  it("maps portals liveness to verify in options", async () => {
    const schedule = await upsertSchedule({
      name: "Portals verify",
      intervalUnit: "hours",
      intervalEvery: 12,
      scanType: "portals",
      options: { since: 7, liveness: true },
    });
    assert.equal(schedule.options.verify, true);
    assert.equal(schedule.cadenceHours, 12);
  });

  it("skips due schedules while a scan is already running", async () => {
    const schedule = await upsertSchedule({
      name: "Due soon",
      intervalUnit: "hours",
      intervalEvery: 1,
      scanType: "portals",
      options: { since: 3 },
      nextRunAt: "2020-01-01T00:00:00.000Z",
      enabled: true,
    });

    __setActiveScanForTests({
      child: { pid: 1 },
      startedAt: new Date().toISOString(),
      scanType: "portals",
    });

    const before = await listSchedules();
    const prior = before.find((s) => s.id === schedule.id);
    assert.equal(prior.nextRunAt, "2020-01-01T00:00:00.000Z");

    const result = await runDueSchedules();
    assert.equal(result.ran, 0);
    assert.ok(result.results.some((r) => r.id === schedule.id && r.skipped));

    const after = await listSchedules();
    const still = after.find((s) => s.id === schedule.id);
    assert.equal(still.nextRunAt, "2020-01-01T00:00:00.000Z");
  });

  it("skips missed slots without running and resumes at the next slot", async () => {
    const schedule = await upsertSchedule({
      name: "Missed daily",
      intervalUnit: "days",
      intervalEvery: 1,
      preferredTime: "09:00",
      timezone: "UTC",
      scanType: "portals",
      nextRunAt: "2020-01-01T09:00:00.000Z",
      enabled: true,
    });
    // Would throw/spawn a scan if it tried to run: make that visible.
    __setActiveScanForTests(null);

    const result = await runDueSchedules({ skipMissedBefore: Date.now() });
    const mine = result.results.find((r) => r.id === schedule.id);
    assert.ok(mine?.missed, "slot reported as missed");

    const after = (await listSchedules()).find((s) => s.id === schedule.id);
    assert.equal(after.lastRunAt, null, "did not run");
    assert.ok(Date.parse(after.nextRunAt) > Date.now(), "next slot is in the future");
    assert.match(after.nextRunAt, /T09:00:00\.000Z$/, "stays on the 09:00 grid");
  });
});
