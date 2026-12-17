import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";

describe("bulk auto-filter / evaluate / status activity", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../db.mjs")} */
  let db;
  /** @type {typeof import("../auto-filter.mjs")} */
  let autoFilter;
  /** @type {typeof import("../bulk-status.mjs")} */
  let bulkStatus;
  /** @type {typeof import("../bulk-run.mjs")} */
  let bulkRun;
  /** @type {typeof import("../running.mjs")} */
  let running;
  /** @type {typeof import("../evaluate.mjs")} */
  let evaluate;
  /** @type {typeof import("../workers.mjs")} */
  let workers;

  before(async () => {
    env = await withTempDataRoot();
    db = await import("../db.mjs");
    autoFilter = await import("../auto-filter.mjs");
    bulkStatus = await import("../bulk-status.mjs");
    bulkRun = await import("../bulk-run.mjs");
    running = await import("../running.mjs");
    evaluate = await import("../evaluate.mjs");
    workers = await import("../workers.mjs");
  });

  after(async () => {
    await env.cleanup();
  });

  beforeEach(async () => {
    await env.cleanup();
    env = await withTempDataRoot();
    const { ensureDataLayout } = await import("../paths.mjs");
    await ensureDataLayout();
    // Re-bind modules after DB reset so they use the new singleton.
    db = await import("../db.mjs");
    autoFilter = await import("../auto-filter.mjs");
    bulkStatus = await import("../bulk-status.mjs");
    bulkRun = await import("../bulk-run.mjs");
    running = await import("../running.mjs");
    evaluate = await import("../evaluate.mjs");
    workers = await import("../workers.mjs");

    for (const id of bulkRun.getBulkRuns().map((r) => r.id)) {
      bulkRun.finishBulkRun(id);
    }
    workers.__testClearWorkers();

    db.upsertInboxJobs([
      {
        url: "https://jobs.example.com/eng",
        company: "Acme",
        role: "Software Engineer",
      },
      {
        url: "https://jobs.example.com/intern",
        company: "Beta",
        role: "Marketing Intern",
      },
      {
        url: "https://jobs.example.com/maybe",
        company: "Gamma",
        role: "Product Manager",
      },
    ]);

    const seeded = db.listInboxJobs({ status: "inbox" });
    attachEvaluation(seeded.find((j) => j.url.endsWith("/eng")), 3.9);
    attachEvaluation(seeded.find((j) => j.url.endsWith("/intern")), 1.5);
    attachEvaluation(seeded.find((j) => j.url.endsWith("/maybe")), 2.4);
  });

  function attachEvaluation(job, score) {
    const conn = db.getDb();
    const ts = new Date().toISOString();
    const info = conn
      .prepare(
        `INSERT INTO evaluations
          (job_id, url, company, role, score, verdict, report_md, provider, model, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        job.id,
        job.url,
        job.company,
        job.role,
        score,
        "eval",
        "# report",
        "chatgpt",
        "gpt-test",
        ts,
      );
    conn
      .prepare(`UPDATE inbox_jobs SET evaluation_id = ?, updated_at = ? WHERE id = ?`)
      .run(Number(info.lastInsertRowid), ts, job.id);
  }

  it("exposes new activity kinds", () => {
    assert.ok(db.ACTIVITY_KINDS.includes("triage_run"));
    assert.ok(db.ACTIVITY_KINDS.includes("auto_filter_run"));
    assert.ok(db.ACTIVITY_KINDS.includes("evaluate_run"));
    assert.ok(db.ACTIVITY_KINDS.includes("bulk_status"));
  });

  it("auto-filter skips below 3, leaves 3.9 in inbox, logs auto_filter_run, and clears running progress", async () => {
    const lines = [];
    const result = await autoFilter.autoFilterInbox({
      apply: true,
      onLine: (_stream, line) => lines.push(line),
    });

    assert.equal(result.movedReady, 0);
    assert.equal(result.movedSkip, 2);
    assert.equal(result.left ?? 0, 1);
    assert.equal(autoFilter.getAutoFilterProgress(), null);
    assert.equal(
      running.listRunningActivities().some((r) => r.kind === "auto_filter_run"),
      false,
    );

    const inboxJobs = db.listInboxJobs({ status: "inbox" });
    assert.ok(inboxJobs.some((j) => j.role === "Software Engineer"));
    assert.equal(db.listInboxJobs({ status: "evaluate" }).length, 0);

    const skipped = db.listInboxJobs({ status: "skip" });
    assert.equal(skipped.length, 2);
    assert.ok(skipped.some((j) => /intern/i.test(j.role || "")));
    assert.ok(skipped.some((j) => /product manager/i.test(j.role || "")));

    const { entries } = db.listActivity({ kind: "auto_filter_run" });
    assert.equal(entries.length, 1);
    assert.match(entries[0].message, /Auto-filtered 3/);
    assert.match(entries[0].message, /left in inbox/);
    assert.match(entries[0].message, /skip/);
    assert.ok(lines.some((l) => /Software Engineer/.test(l)));
    assert.ok(lines.some((l) => / → skip| → leave/.test(l)));
  });

  it("auto-filters every evaluated inbox job when no limit is passed", async () => {
    db.upsertInboxJobs(
      Array.from({ length: 60 }, (_, i) => ({
        url: `https://jobs.example.com/bulk-${i}`,
        company: "Bulk Co",
        role: "Software Engineer",
      })),
    );
    for (const job of db.listInboxJobs({ status: "inbox" })) {
      if (job.url.includes("/bulk-")) attachEvaluation(job, 4.1);
    }

    const result = await autoFilter.autoFilterInbox({ apply: true });
    assert.equal(result.results.length, 63);
    assert.equal(result.movedReady, 60);
    assert.equal(
      db.listInboxJobs({ status: "inbox" }).filter((j) => j.role === "Software Engineer")
        .length,
      1,
    );
    assert.equal(
      db.listInboxJobs({ status: "ready" }).filter((j) => j.url.includes("/bulk-"))
        .length,
      60,
    );
  });

  it("ignores unevaluated inbox jobs", async () => {
    db.upsertInboxJobs([
      {
        url: "https://jobs.example.com/uneval",
        company: "Delta",
        role: "Software Engineer",
      },
    ]);

    const result = await autoFilter.autoFilterInbox({ apply: true });
    assert.equal(result.results.length, 3);
    assert.equal(
      db.listInboxJobs({ status: "inbox" }).some((j) => j.url.endsWith("/uneval")),
      true,
    );
  });

  it("keeps evaluated jobs scoring 3.0 through 3.9 in inbox", async () => {
    const keep = db
      .listInboxJobs({ status: "inbox" })
      .find((j) => j.url.endsWith("/eng"));
    attachEvaluation(keep, 3.0);

    const result = await autoFilter.autoFilterInbox({ apply: true });
    const scored = result.results.find((r) => r.url?.endsWith("/eng"));
    assert.equal(scored?.score, 3);
    assert.equal(scored?.suggest, "leave");
    assert.equal(
      db.listInboxJobs({ status: "inbox" }).some((j) => j.url.endsWith("/eng")),
      true,
    );
  });

  it("moves scores above 3.9 to Filtered", async () => {
    const move = db
      .listInboxJobs({ status: "inbox" })
      .find((j) => j.url.endsWith("/eng"));
    attachEvaluation(move, 4.0);

    const result = await autoFilter.autoFilterInbox({ apply: true });
    const scored = result.results.find((r) => r.url?.endsWith("/eng"));
    assert.equal(scored?.score, 4);
    assert.equal(scored?.suggest, "ready");
    assert.equal(
      db.listInboxJobs({ status: "ready" }).some((j) => j.url.endsWith("/eng")),
      true,
    );
  });

  it("honors an explicit auto-filter limit", async () => {
    db.upsertInboxJobs(
      Array.from({ length: 10 }, (_, i) => ({
        url: `https://jobs.example.com/limit-${i}`,
        company: "Limit Co",
        role: "Software Engineer",
      })),
    );
    for (const job of db.listInboxJobs({ status: "inbox" })) {
      if (job.url.includes("/limit-")) attachEvaluation(job, 4.0);
    }

    const result = await autoFilter.autoFilterInbox({ apply: false, limit: 4 });
    assert.equal(result.results.length, 4);
  });

  it("auto-filter skips jobs from blacklisted companies", async () => {
    const companies = await import("../companies.mjs");
    companies.upsertCompany({ name: "Acme" });
    await companies.setCompanyBlacklist("acme", true);

    // Direct insert: ingest path would already skip; auto-filter must still catch
    // inbox rows that slipped through (e.g. blacklisted after import).
    const ts = new Date().toISOString();
    db.getDb()
      .prepare(
        `INSERT INTO inbox_jobs
          (url, done, status, status_changed_at, company, role, location,
           compensation, posted_at, note, labels_json, sort_order, created_at, updated_at)
         VALUES (?, 0, 'inbox', ?, 'Acme', 'Staff Software Engineer', NULL,
                 NULL, NULL, NULL, NULL, 99, ?, ?)`,
      )
      .run("https://jobs.example.com/acme-eng-inbox", ts, ts, ts);
    attachEvaluation(
      db
        .listInboxJobs({ status: "inbox" })
        .find((j) => j.url.endsWith("/acme-eng-inbox")),
      4.2,
    );

    const result = await autoFilter.autoFilterInbox({ apply: true });
    const scored = result.results.find((r) =>
      r.url?.endsWith("/acme-eng-inbox"),
    );
    assert.equal(scored?.verdict, "FAIL");
    assert.equal(scored?.suggest, "skip");
    assert.ok(
      scored?.reasons.some((x) => /company blacklisted/i.test(x)),
    );
    assert.equal(
      db
        .listInboxJobs({ includeDone: true })
        .find((j) => j.url.endsWith("/acme-eng-inbox"))?.status,
      "skip",
    );
    assert.equal(
      db.listInboxJobs({ status: "inbox" }).some((j) =>
        j.url.endsWith("/acme-eng-inbox"),
      ),
      false,
    );
  });

  it("surfaces auto-filter in listRunningActivities while applying", async () => {
    let sawRunning = false;
    await autoFilter.autoFilterInbox({
      apply: true,
      onLine: () => {
        const progress = autoFilter.getAutoFilterProgress();
        if (progress) {
          sawRunning = true;
          const listed = running.listRunningActivities();
          assert.ok(
            listed.some((r) => r.id === "auto-filter" && r.kind === "auto_filter_run"),
          );
        }
      },
    });
    assert.equal(sawRunning, true);
    assert.equal(autoFilter.getAutoFilterProgress(), null);
  });

  it("bulk-status moves sequentially, logs summary, and clears bulk run", async () => {
    const jobs = db.listInboxJobs({ status: "inbox" });
    const ids = jobs.map((j) => j.id);
    const lines = [];
    const result = await bulkStatus.bulkSetJobStatus({
      ids,
      status: "evaluate",
      onLine: (_s, line) => lines.push(line),
    });

    assert.equal(result.ok, 3);
    assert.equal(result.errors, 0);
    assert.equal(db.listInboxJobs({ status: "evaluate" }).length, 3);
    assert.equal(bulkRun.getBulkRuns().length, 0);
    assert.equal(
      running.listRunningActivities().some((r) => r.kind === "bulk_status"),
      false,
    );

    const summary = db.listActivity({ kind: "bulk_status" });
    assert.equal(summary.entries.length, 1);
    assert.match(summary.entries[0].message, /Moved 3 jobs to evaluate/);

    const statuses = db.listActivity({ kind: "job_status" });
    assert.equal(statuses.entries.length, 3);
    assert.ok(lines.some((l) => /1\/3/.test(l)));
    assert.ok(lines.some((l) => /3\/3/.test(l)));
  });

  it("bulk-run registry appears in running activities", () => {
    bulkRun.startBulkRun({
      id: "evaluate-test",
      kind: "evaluate_run",
      title: "Evaluating 2 jobs",
      total: 2,
    });
    bulkRun.updateBulkRun("evaluate-test", {
      done: 1,
      current: "Eng · Acme",
    });
    const listed = running.listRunningActivities();
    const row = listed.find((r) => r.id === "evaluate-test");
    assert.ok(row);
    assert.equal(row.kind, "evaluate_run");
    assert.equal(row.progress?.done, 1);
    assert.equal(row.progress?.total, 2);
    assert.equal(row.current, "Eng · Acme");
    bulkRun.finishBulkRun("evaluate-test");
    assert.equal(
      running.listRunningActivities().some((r) => r.id === "evaluate-test"),
      false,
    );
  });

  it("surfaces single evaluate workers in listRunningActivities", () => {
    const job = db.listInboxJobs({ status: "inbox" })[0];
    const workerId = workers.__testRegisterWorker({
      id: "eval-single",
      kind: "evaluate",
      jobId: job.id,
      phase: "running",
    });
    const listed = running.listRunningActivities();
    const row = listed.find((r) => r.id === `evaluate-${workerId}`);
    assert.ok(row);
    assert.equal(row.kind, "evaluate_run");
    assert.match(row.title, /Software Engineer|Acme|Evaluating/);
    assert.equal(row.current, "running");
    workers.__testClearWorkers();
    assert.equal(
      running.listRunningActivities().some((r) => r.kind === "evaluate_run"),
      false,
    );
  });

  it("hides evaluate workers while a bulk evaluate_run is active", () => {
    const job = db.listInboxJobs({ status: "inbox" })[0];
    workers.__testRegisterWorker({
      id: "eval-under-bulk",
      kind: "evaluate",
      jobId: job.id,
      phase: "parsing",
    });
    bulkRun.startBulkRun({
      id: "evaluate-batch",
      kind: "evaluate_run",
      title: "Evaluating 2 jobs",
      total: 2,
    });
    const listed = running.listRunningActivities();
    assert.ok(listed.some((r) => r.id === "evaluate-batch"));
    assert.equal(
      listed.some((r) => r.id === "evaluate-eval-under-bulk"),
      false,
    );
    bulkRun.finishBulkRun("evaluate-batch");
    assert.ok(
      running
        .listRunningActivities()
        .some((r) => r.id === "evaluate-eval-under-bulk"),
    );
  });

  it("evaluateJob logs evaluate_run on failure", async () => {
    const job = db.listInboxJobs({ status: "inbox" })[0];
    await assert.rejects(
      () =>
        evaluate.evaluateJob({
          jobId: job.id,
          jdText: "Build APIs in Go.\nMust have: Go.",
          provider: "chatgpt",
          skipGates: true,
          moveToEvaluate: false,
        }),
      /Master CV is empty|OpenAI API key/i,
    );

    const { entries } = db.listActivity({ kind: "evaluate_run" });
    assert.ok(entries.length >= 1);
    assert.match(entries[0].message, /failed/i);
    assert.equal(entries[0].jobId, job.id);
  });
});
