import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";
import {
  offerToInboxJob,
  parseLiveOfferLine,
} from "../scan-offers.mjs";

describe("scan-offers", () => {
  it("parses live offer JSON lines", () => {
    const line =
      '{"kind":"offer","company":"Acme","title":"Engineer","url":"https://jobs.example/1","location":"Remote","postedAt":"2026-12-07","source":"greenhouse-full"}';
    const offer = parseLiveOfferLine(line);
    assert.equal(offer?.company, "Acme");
    assert.equal(offer?.title, "Engineer");
    assert.equal(offer?.url, "https://jobs.example/1");
    assert.equal(offer?.source, "greenhouse-full");
  });

  it("rejects non-offer lines", () => {
    assert.equal(parseLiveOfferLine("hello"), null);
    assert.equal(parseLiveOfferLine('{"kind":"status"}'), null);
    assert.equal(
      parseLiveOfferLine('{"kind":"offer","company":"A","title":"T"}'),
      null,
    );
  });

  it("maps offers into inbox jobs", () => {
    const job = offerToInboxJob({
      company: "Acme",
      title: "Engineer",
      url: "https://jobs.example/1",
      location: "Remote",
      postedAt: "2026-12-07",
      source: "lever-full",
    });
    assert.equal(job.role, "Engineer");
    assert.equal(job.status, "inbox");
    assert.equal(job.labels?.source, "lever-full");
  });
});

describe("ingestOfferToInbox", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../db.mjs")} */
  let db;

  before(async () => {
    env = await withTempDataRoot();
    db = await import("../db.mjs");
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

  it("creates then updates without duplicating", () => {
    const first = db.ingestOfferToInbox(
      offerToInboxJob({
        company: "Acme",
        title: "Engineer",
        url: "https://jobs.example/live-1",
        source: "greenhouse-full",
      }),
    );
    assert.equal(first?.created, true);
    assert.equal(first?.counts.inbox, 1);

    const second = db.ingestOfferToInbox(
      offerToInboxJob({
        company: "Acme Inc",
        title: "Senior Engineer",
        url: "https://jobs.example/live-1",
        source: "greenhouse-full",
      }),
    );
    assert.equal(second?.created, false);
    assert.equal(second?.counts.inbox, 1);
    assert.equal(second?.job.company, "Acme Inc");
    assert.equal(db.listInboxJobs({ status: "inbox" }).length, 1);
  });
});
