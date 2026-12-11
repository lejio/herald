import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { withTempDataRoot } from "./helpers.mjs";
import {
  openDatabase,
  insertScanRun,
  listScanRuns,
  getScanRun,
  updateScanRunPayload,
  scanRunExistsForTimestamp,
} from "../db.mjs";

describe("scan_runs persistence", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let ctx;

  before(async () => {
    ctx = await withTempDataRoot();
    await openDatabase();
  });

  after(async () => {
    await ctx.cleanup();
  });

  it("inserts a Project X Reverse ATS row with logs and metrics", () => {
    const timestamp = "2026-12-08T03:11:00.000Z";
    const inserted = insertScanRun({
      timestamp,
      status: "completed",
      scanType: "ats-full",
      companies: 1803,
      found: 21,
      new_added: 21,
      added: 21,
      errors: 927,
      logs: [
        {
          stream: "stderr",
          line: "Reverse ATS scan — ats: greenhouse, lever | since 7d | limit 500/ats | shuffled",
        },
        { stream: "stderr", line: "⚙  greenhouse — 500 companies" },
      ],
      source: "project-x",
    });

    assert.ok(inserted.id > 0);
    assert.equal(scanRunExistsForTimestamp(timestamp), true);

    const run = getScanRun(inserted.id);
    assert.ok(run);
    assert.equal(run.scanType, "ats-full");
    assert.equal(run.found, 21);
    assert.equal(run.companies, 1803);
    assert.equal(Array.isArray(run.logs), true);
    assert.equal(run.logs.length, 2);

    const listed = listScanRuns({ limit: 10 });
    assert.ok(listed.some((r) => r.id === inserted.id));
  });

  it("enriches an existing scanner row with logs", () => {
    const timestamp = "2026-12-08T04:00:00.000Z";
    const inserted = insertScanRun({
      timestamp,
      status: "completed",
      companies: 10,
      found: 2,
      new_added: 2,
      source: "scanner",
    });
    const updated = updateScanRunPayload(inserted.id, {
      scanType: "portals",
      logs: [{ stream: "stdout", line: "hello" }],
      projectXEnriched: true,
    });
    assert.ok(updated);
    assert.equal(updated.scanType, "portals");
    assert.equal(updated.logs.length, 1);
    assert.equal(updated.companies, 10);
  });
});
