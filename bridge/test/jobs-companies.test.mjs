import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";

describe("jobs status + companies", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../db.mjs")} */
  let db;
  /** @type {typeof import("../companies.mjs")} */
  let companies;

  before(async () => {
    env = await withTempDataRoot();
    db = await import("../db.mjs");
    companies = await import("../companies.mjs");
  });

  after(async () => {
    await env.cleanup();
  });

  beforeEach(async () => {
    await env.cleanup();
    env = await withTempDataRoot();
    const { ensureDataLayout } = await import("../paths.mjs");
    await ensureDataLayout();
  });

  it("migrates status pipeline and counts", async () => {
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/1", company: "Acme", role: "Eng" },
      {
        url: "https://jobs.example.com/2",
        company: "Acme",
        role: "PM",
        done: true,
      },
    ]);

    const pending = db.listInboxJobs();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].status, "inbox");

    const all = db.listInboxJobs({ includeDone: true });
    const skipped = all.find((j) => j.url.endsWith("/2"));
    assert.equal(skipped?.status, "skip");

    const job = pending[0];
    await db.setJobStatus(job.id, "applied");
    const applied = db.listInboxJobs({ status: "applied" });
    assert.equal(applied.length, 1);
    assert.ok(applied[0].appliedAt);

    const counts = db.jobStatusCounts();
    assert.equal(counts.applied, 1);
    assert.equal(counts.skip, 1);
    assert.equal(counts.inbox, 0);
  });

  it("attaches evaluation score on listed jobs", async () => {
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/scored", company: "Acme", role: "Eng" },
    ]);
    const job = db.listInboxJobs()[0];
    assert.equal(job.score, undefined);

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
        4.2,
        "Strong fit",
        "# report",
        "chatgpt",
        "gpt-test",
        ts,
      );
    conn
      .prepare(`UPDATE inbox_jobs SET evaluation_id = ?, updated_at = ? WHERE id = ?`)
      .run(Number(info.lastInsertRowid), ts, job.id);

    const listed = db.listInboxJobs({ includeDone: true }).find((j) => j.id === job.id);
    assert.equal(listed?.score, 4.2);
    assert.equal(listed?.verdict, "Strong fit");
    assert.equal(listed?.evaluationId, Number(info.lastInsertRowid));
  });

  it("tracks companies and enforces caps", async () => {
    companies.upsertCompany({
      name: "Acme",
      lifetimeLimit: 1,
      periodLimit: 1,
      periodDays: 30,
    });
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/a", company: "Acme", role: "A" },
      { url: "https://jobs.example.com/b", company: "Acme", role: "B" },
    ]);
    const jobs = db.listInboxJobs({ status: "inbox" });
    await db.setJobStatus(jobs[0].id, "applied");

    const caps = companies.checkApplyCaps("Acme");
    assert.equal(caps.ok, false);
    assert.match(caps.reason, /cap/i);

    const forced = companies.checkApplyCaps("Acme", { force: true });
    assert.equal(forced.ok, true);

    const detail = companies.getCompany("acme");
    assert.equal(detail.counts.lifetimeApplied, 1);
    assert.ok(Array.isArray(detail.appliedAts));
    assert.equal(detail.appliedAts.length + detail.undatedApplied, 1);
    assert.ok(detail.activity.length === 12);
  });

  it("falls back to built-in tracking defaults", () => {
    assert.deepEqual(companies.getTrackingDefaults(), {
      lifetimeLimit: 3,
      periodLimit: null,
      periodDays: 30,
    });
    const c = companies.upsertCompany({ name: "Fresh Co" });
    assert.equal(c.useDefaults, true);
    assert.equal(c.lifetimeLimit, 3);
  });

  it("applies saved defaults to companies that follow them", () => {
    companies.upsertCompany({ name: "Follower" });
    companies.upsertCompany({
      name: "Override",
      lifetimeLimit: 1,
      periodLimit: 2,
      periodDays: 14,
    });

    const saved = companies.setTrackingDefaults({
      lifetimeLimit: 5,
      periodLimit: 2,
      periodDays: 60,
    });
    assert.deepEqual(saved, { lifetimeLimit: 5, periodLimit: 2, periodDays: 60 });

    const follower = companies.getCompany("follower");
    assert.equal(follower.useDefaults, true);
    assert.equal(follower.lifetimeLimit, 5);
    assert.equal(follower.periodLimit, 2);
    assert.equal(follower.periodDays, 60);

    const override = companies.getCompany("override");
    assert.equal(override.useDefaults, false);
    assert.equal(override.lifetimeLimit, 1);
    assert.equal(override.periodDays, 14);

    // Switching back keeps the stored override but follows the defaults.
    const back = companies.upsertCompany({
      name: "Override",
      slug: "override",
      useDefaults: true,
    });
    assert.equal(back.lifetimeLimit, 5);
    assert.equal(back.customLimits.lifetimeLimit, 1);
  });

  it("enforces the default cap for companies without an override", async () => {
    companies.setTrackingDefaults({ lifetimeLimit: 1 });
    companies.upsertCompany({ name: "Capped" });
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/c1", company: "Capped", role: "A" },
    ]);
    const [job] = db.listInboxJobs({ status: "inbox" });
    await db.setJobStatus(job.id, "applied");
    const caps = companies.checkApplyCaps("Capped");
    assert.equal(caps.ok, false);
    assert.match(caps.reason, /\(1\)/);
  });

  it("rejects invalid tracking values", () => {
    assert.throws(() => companies.setTrackingDefaults({ lifetimeLimit: 0 }), /Lifetime cap/);
    assert.throws(() => companies.setTrackingDefaults({ periodDays: 1.5 }), /Period length/);
    assert.throws(
      () => companies.upsertCompany({ name: "Bad", lifetimeLimit: 500 }),
      /Lifetime cap/,
    );
    assert.equal(companies.setTrackingDefaults({ periodLimit: null }).periodLimit, null);
  });

  it("upgrades legacy rows: custom limits stay overrides", async () => {
    // Recreate the pre-upgrade shape: no use_defaults column.
    companies.listCompanies();
    let database = db.getDb();
    database.exec(`ALTER TABLE companies DROP COLUMN use_defaults`);
    database.exec(`
      INSERT INTO companies (name, slug, lifetime_limit, period_limit, period_days, created_at, updated_at)
      VALUES ('Legacy Default', 'legacy-default', 3, NULL, 30, 'x', 'x'),
             ('Legacy Custom', 'legacy-custom', 7, NULL, 30, 'x', 'x'),
             ('Legacy Period', 'legacy-period', 3, 2, 14, 'x', 'x');
    `);
    // Reopen so the lazy upgrade runs on a "new" connection.
    db.resetDatabaseForTests();
    await db.openDatabase();

    const byDefault = companies.getCompany("legacy-default");
    assert.equal(byDefault.useDefaults, true);

    const custom = companies.getCompany("legacy-custom");
    assert.equal(custom.useDefaults, false);
    assert.equal(custom.lifetimeLimit, 7);

    const period = companies.getCompany("legacy-period");
    assert.equal(period.useDefaults, false);
    assert.equal(period.periodLimit, 2);
    assert.equal(period.periodDays, 14);

    // Changing the default only moves companies that follow it.
    companies.setTrackingDefaults({ lifetimeLimit: 9 });
    assert.equal(companies.getCompany("legacy-default").lifetimeLimit, 9);
    assert.equal(companies.getCompany("legacy-custom").lifetimeLimit, 7);
  });

  it("blacklisting a company skips open jobs and logs activity", async () => {
    companies.upsertCompany({ name: "Lockheed" });
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/lk-1", company: "Lockheed", role: "Eng" },
      { url: "https://jobs.example.com/lk-2", company: "Lockheed", role: "PM" },
      { url: "https://jobs.example.com/other", company: "Acme", role: "Eng" },
    ]);
    const [applied] = db.listInboxJobs({ status: "inbox" }).filter((j) =>
      j.url.endsWith("/lk-2"),
    );
    await db.setJobStatus(applied.id, "applied");

    const company = await companies.setCompanyBlacklist("lockheed", true);
    assert.equal(company.blacklisted, true);
    assert.equal(company.tracked, false);
    assert.equal(company.skippedJobs, 1);

    const all = db.listInboxJobs({ includeDone: true });
    assert.equal(all.find((j) => j.url.endsWith("/lk-1"))?.status, "skip");
    assert.equal(all.find((j) => j.url.endsWith("/lk-2"))?.status, "applied");
    assert.equal(all.find((j) => j.url.endsWith("/other"))?.status, "inbox");

    const { entries: activity } = db.listActivity({ limit: 20 });
    assert.ok(
      activity.some((a) => /Blacklisted Lockheed/i.test(a.message)),
      "expected company blacklist activity entry",
    );
    assert.ok(
      activity.some(
        (a) =>
          a.kind === "job_status" &&
          a.company === "Lockheed" &&
          /→ skip/i.test(a.message),
      ),
      "expected per-job skip activity",
    );
  });

  it("ingests new jobs for blacklisted companies as skip (name + alias)", async () => {
    companies.upsertCompany({
      name: "Lockheed Martin",
      aliases: ["Lockheed"],
    });
    await companies.setCompanyBlacklist("lockheed-martin", true);

    db.upsertInboxJobs([
      {
        url: "https://jobs.example.com/lk-new",
        company: "Lockheed Martin",
        role: "Eng",
      },
      {
        url: "https://jobs.example.com/lk-alias",
        company: "Lockheed",
        role: "Eng",
      },
      {
        url: "https://jobs.example.com/ok",
        company: "Acme",
        role: "Eng",
      },
    ]);

    const all = db.listInboxJobs({ includeDone: true });
    assert.equal(all.find((j) => j.url.endsWith("/lk-new"))?.status, "skip");
    assert.equal(all.find((j) => j.url.endsWith("/lk-alias"))?.status, "skip");
    assert.equal(all.find((j) => j.url.endsWith("/ok"))?.status, "inbox");
    assert.match(
      all.find((j) => j.url.endsWith("/lk-new"))?.note || "",
      /Company blacklisted/i,
    );

    const ingested = db.ingestOfferToInbox({
      url: "https://jobs.example.com/lk-offer",
      company: "lockheed martin",
      role: "SWE",
    });
    assert.equal(ingested.created, true);
    assert.equal(ingested.job.status, "skip");
    assert.equal(
      companies.isCompanyBlacklisted("Lockheed"),
      "Lockheed Martin",
    );
  });

  it("attaches evaluation scores to jobs and best fit to the summary", () => {
    companies.upsertCompany({ name: "Scored" });
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/s1", company: "Scored", role: "Low" },
      { url: "https://jobs.example.com/s2", company: "Scored", role: "High" },
      { url: "https://jobs.example.com/s3", company: "Scored", role: "Unrated" },
    ]);
    const database = db.getDb();
    const rows = database
      .prepare(`SELECT id, role FROM inbox_jobs WHERE company = 'Scored'`)
      .all();
    for (const [role, score] of [["Low", 3.1], ["High", 4.6]]) {
      const job = rows.find((r) => r.role === role);
      const info = database
        .prepare(
          `INSERT INTO evaluations (job_id, score, verdict, created_at) VALUES (?, ?, ?, 'x')`,
        )
        .run(job.id, score, `${role} verdict`);
      database
        .prepare(`UPDATE inbox_jobs SET evaluation_id = ? WHERE id = ?`)
        .run(info.lastInsertRowid, job.id);
    }
    const detail = companies.getCompany("scored");
    assert.equal(detail.bestScore, 4.6);
    assert.equal(detail.jobs.find((j) => j.role === "High").score, 4.6);
    assert.equal(detail.jobs.find((j) => j.role === "Unrated").score, undefined);
    assert.equal(companies.listCompanies({ q: "scored" })[0].bestScore, 4.6);
  });
});
