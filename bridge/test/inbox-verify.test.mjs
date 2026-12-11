import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";

describe("inbox verify + activity log", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../db.mjs")} */
  let db;
  /** @type {typeof import("../inbox.mjs")} */
  let inbox;

  before(async () => {
    env = await withTempDataRoot();
    db = await import("../db.mjs");
    inbox = await import("../inbox.mjs");
  });

  after(async () => {
    await env.cleanup();
  });

  beforeEach(async () => {
    await env.cleanup();
    env = await withTempDataRoot();
    const { ensureDataLayout } = await import("../paths.mjs");
    await ensureDataLayout();
    db.upsertInboxJobs([
      { url: "https://jobs.example.com/live", company: "Acme", role: "Eng" },
      { url: "https://jobs.example.com/dead", company: "Beta", role: "PM" },
      { url: "https://jobs.example.com/unsure", company: "Gamma", role: "QA" },
    ]);
  });

  const verdictFor = {
    "https://jobs.example.com/live": { result: "active" },
    "https://jobs.example.com/dead": {
      result: "expired",
      reason: "listing_removed",
    },
    "https://jobs.example.com/unsure": { result: "uncertain" },
  };
  const verifier = async (offers) =>
    offers.map((o) => ({ url: o.url, ...verdictFor[o.url] }));

  it("skips only expired jobs and reports counts", async () => {
    const res = await inbox.verifyInboxJobs({ verifier });
    assert.equal(res.checked, 3);
    assert.equal(res.active, 1);
    assert.equal(res.expired, 1);
    assert.equal(res.uncertain, 1);

    const pending = db.listInboxJobs({ status: "inbox" });
    assert.deepEqual(
      pending.map((j) => j.url).sort(),
      ["https://jobs.example.com/live", "https://jobs.example.com/unsure"],
    );
    const skipped = db.listInboxJobs({ status: "skip" });
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].url, "https://jobs.example.com/dead");
    assert.match(skipped[0].note || "", /expired/);
  });

  it("only checks the given urls", async () => {
    let seen = [];
    const res = await inbox.verifyInboxJobs({
      urls: ["https://jobs.example.com/live"],
      verifier: async (offers) => {
        seen = offers.map((o) => o.url);
        return offers.map((o) => ({ url: o.url, result: "active" }));
      },
    });
    assert.deepEqual(seen, ["https://jobs.example.com/live"]);
    assert.equal(res.checked, 1);
    assert.equal(db.listInboxJobs({ status: "inbox" }).length, 3);
  });

  it("logs verify_run and job_expired without a duplicate job_status", async () => {
    await inbox.verifyInboxJobs({ verifier });
    const { entries } = db.listActivity({});
    const kinds = entries.map((e) => e.kind);
    assert.ok(kinds.includes("verify_run"));
    assert.equal(kinds.filter((k) => k === "job_expired").length, 1);
    assert.equal(kinds.includes("job_status"), false);
    const expired = entries.find((e) => e.kind === "job_expired");
    assert.equal(expired?.company, "Beta");
  });

  it("keeps activity entries after a job is removed and filters by kind", async () => {
    await inbox.updateInboxItem({
      url: "https://jobs.example.com/live",
      action: "done",
    });
    await inbox.updateInboxItem({
      url: "https://jobs.example.com/unsure",
      action: "remove",
    });
    const all = db.listActivity({});
    assert.ok(all.entries.some((e) => e.kind === "job_status"));
    const removed = db.listActivity({ kind: "job_removed" });
    assert.equal(removed.entries.length, 1);
    assert.equal(removed.entries[0].company, "Gamma");
  });

  it("paginates activity with a cursor", async () => {
    for (let i = 0; i < 5; i++) {
      db.logActivity({ kind: "scan_completed", message: `scan ${i}` });
    }
    const first = db.listActivity({ limit: 2 });
    assert.equal(first.entries.length, 2);
    assert.ok(first.nextBefore);
    const second = db.listActivity({ limit: 2, before: first.nextBefore });
    assert.equal(second.entries.length, 2);
    assert.ok(second.entries[0].id < first.entries[1].id);
  });

  it("leaves non-http jobs untouched without launching a browser", async () => {
    db.upsertInboxJobs([
      { url: "local:seed", company: "SeedCo", role: "Intern" },
    ]);
    // Real verifyOffers: only local: URLs, so no Obscura session is started.
    const res = await inbox.verifyInboxJobs({
      urls: ["local:seed"],
      verifier: (await import("../obscura-liveness.mjs")).verifyOffers,
    });
    assert.equal(res.checked, 1);
    assert.equal(res.skipped, 1);
    assert.equal(res.expired, 0);
    assert.ok(
      db.listInboxJobs({ status: "inbox" }).some((j) => j.url === "local:seed"),
    );
  });

  it("treats a missing verdict as uncertain, never expired", async () => {
    const res = await inbox.verifyInboxJobs({ verifier: async () => [] });
    assert.equal(res.checked, 3);
    assert.equal(res.uncertain, 3);
    assert.equal(db.listInboxJobs({ status: "inbox" }).length, 3);
  });

  it("releases the busy lock after a verifier failure", async () => {
    await assert.rejects(
      inbox.verifyInboxJobs({
        verifier: async () => {
          throw new Error("obscura failed to start");
        },
      }),
      /obscura failed to start/,
    );
    assert.equal(inbox.isVerifyRunning(), false);
    const res = await inbox.verifyInboxJobs({ verifier });
    assert.equal(res.checked, 3);
  });

  it("exposes live progress while verifying and clears it afterwards", async () => {
    assert.equal(inbox.getVerifyProgress(), null);
    let release;
    const gate = new Promise((r) => (release = r));
    let midRun;
    const run = inbox.verifyInboxJobs({
      verifier: async (offers, opts) => {
        opts.onStart({ offer: offers[0] });
        midRun = inbox.getVerifyProgress();
        opts.onProgress({
          offer: offers[0],
          verdict: { url: offers[0].url, result: "active" },
        });
        opts.onProgress({
          offer: offers[1],
          verdict: { url: offers[1].url, result: "expired" },
        });
        await gate;
        return offers.map((o) => ({ url: o.url, result: "active" }));
      },
    });
    await new Promise((r) => setTimeout(r, 10));
    const progress = inbox.getVerifyProgress();
    assert.equal(midRun.current.company, "Acme");
    assert.equal(progress.total, 3);
    assert.equal(progress.checked, 2);
    assert.equal(progress.active, 1);
    assert.equal(progress.expired, 1);

    const { listRunningActivities } = await import("../running.mjs");
    const [item] = listRunningActivities();
    assert.equal(item.kind, "verify_run");
    assert.deepEqual(item.progress, { done: 2, total: 3 });

    release();
    await run;
    assert.equal(inbox.getVerifyProgress(), null);
    assert.equal(listRunningActivities().length, 0);
  });

  it("rejects concurrent verification runs", async () => {
    let release;
    const gate = new Promise((r) => (release = r));
    const first = inbox.verifyInboxJobs({
      verifier: async (offers) => {
        await gate;
        return offers.map((o) => ({ url: o.url, result: "active" }));
      },
    });
    await assert.rejects(
      inbox.verifyInboxJobs({ verifier }),
      (err) => err.code === "VERIFY_BUSY",
    );
    release();
    await first;
  });
});
