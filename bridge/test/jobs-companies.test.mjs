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
    assert.ok(detail.activity.length === 12);
  });
});
