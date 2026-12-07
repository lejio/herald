import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";

describe("inbox db APIs", () => {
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
  });

  it("upserts jobs and lists pending by default", async () => {
    db.upsertInboxJobs([
      {
        url: "https://jobs.example.com/1",
        company: "Acme",
        role: "Engineer",
        location: "Remote",
        done: false,
      },
      {
        url: "https://jobs.example.com/2",
        company: "Beta",
        role: "Manager",
        done: true,
      },
    ]);

    const pending = await inbox.listInbox();
    assert.equal(pending.length, 1);
    assert.equal(pending[0].url, "https://jobs.example.com/1");
    assert.equal(pending[0].company, "Acme");

    const all = await inbox.listInbox({ includeDone: true });
    assert.equal(all.length, 2);
  });

  it("marks done, removes, and clears", async () => {
    db.upsertInboxJobs([
      {
        url: "https://jobs.example.com/1",
        company: "Acme",
        role: "Engineer",
      },
      {
        url: "https://jobs.example.com/2",
        company: "Beta",
        role: "Manager",
      },
    ]);

    await inbox.updateInboxItem({
      url: "https://jobs.example.com/1",
      action: "done",
    });
    let jobs = await inbox.listInbox({ includeDone: true });
    const doneJob = jobs.find((j) => j.url.includes("/1"));
    assert.equal(doneJob?.done, true);

    await inbox.updateInboxItem({
      url: "https://jobs.example.com/2",
      action: "remove",
    });
    jobs = await inbox.listInbox({ includeDone: true });
    assert.equal(jobs.length, 1);
    assert.ok(jobs[0].url.includes("/1"));

    await inbox.updateInboxItem({ url: "", action: "clear" });
    jobs = await inbox.listInbox({ includeDone: true });
    assert.equal(jobs.length, 0);
  });
});
