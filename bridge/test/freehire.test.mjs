import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { openDatabase, resetDatabaseForTests } from "../db.mjs";
import {
  ingestOfferToInbox,
  findInboxJobByFreehireSlug,
  listSyncConflicts,
  getSyncLink,
  listInboxJobs,
} from "../db.mjs";
import { withTempDataRoot } from "./helpers.mjs";
import {
  heraldStatusToFreehireStage,
  freehireStageToHeraldStatus,
  freehireJobToOffer,
  freehireJobUrl,
  syncHash,
  pipelineSyncPayload,
  freehireProfileToHerald,
  heraldProfileToFreehireImport,
} from "../freehire-map.mjs";
import {
  getFreehireSettingsPublic,
  setFreehireSettings,
  getFreehireSettings,
} from "../freehire-settings.mjs";
import { freehireRequest, FreehireApiError } from "../freehire-client.mjs";
import { offerToInboxJob } from "../scan-offers.mjs";
import {
  runFreehireSync,
  resolveFreehireConflict,
  testFreehireConnection,
} from "../freehire-sync.mjs";
import { runFreehireSource } from "../freehire-source.mjs";
import { setJobStatus } from "../db.mjs";

/** @type {Awaited<ReturnType<typeof withTempDataRoot>> | null} */
let ctx = null;

beforeEach(async () => {
  ctx = await withTempDataRoot();
  await openDatabase();
});

afterEach(async () => {
  await ctx?.cleanup();
  ctx = null;
  resetDatabaseForTests();
});

describe("freehire stage map", () => {
  it("maps herald statuses both ways", () => {
    assert.equal(heraldStatusToFreehireStage("inbox"), null);
    assert.equal(heraldStatusToFreehireStage("applied"), "applied");
    assert.equal(heraldStatusToFreehireStage("interview"), "interview");
    assert.equal(heraldStatusToFreehireStage("skip"), "withdrawn");
    assert.equal(freehireStageToHeraldStatus("screening"), "interview");
    assert.equal(freehireStageToHeraldStatus("offer"), "interview");
    assert.equal(freehireStageToHeraldStatus("withdrawn"), "skip");
    assert.equal(freehireStageToHeraldStatus(null, { saved: true }), "inbox");
  });
});

describe("freehire job url / offer", () => {
  it("prefers apply_url when url empty", () => {
    const job = {
      public_slug: "senior-go-acme",
      title: "Senior Go",
      company: "Acme",
      url: "",
      apply_url: "https://freehire.me/api/v1/go/senior-go-acme",
      location: "Remote",
    };
    assert.equal(freehireJobUrl(job), job.apply_url);
    const offer = freehireJobToOffer(job);
    assert.equal(offer.source, "freehire");
    assert.equal(offer.freehireSlug, "senior-go-acme");
    assert.equal(offer.url, job.apply_url);
  });
});

describe("freehire settings", () => {
  it("masks api key and supports partial update", () => {
    setFreehireSettings({ apiKey: "fhk_test_secret" });
    const pub = getFreehireSettingsPublic();
    assert.equal(pub.hasKey, true);
    assert.equal(pub.apiKey, "••••••••");
    assert.notEqual(getFreehireSettings().apiKey, "••••••••");

    setFreehireSettings({ enabled: false });
    assert.equal(getFreehireSettings().apiKey, "fhk_test_secret");
    assert.equal(getFreehireSettings().enabled, false);

    setFreehireSettings({ apiKey: "" });
    assert.equal(getFreehireSettingsPublic().hasKey, false);
  });
});

describe("freehire ingest", () => {
  it("stores slug on labels and external_ids", () => {
    const offer = freehireJobToOffer({
      public_slug: "role-acme-1",
      title: "Engineer",
      company: "Acme",
      apply_url: "https://freehire.me/api/v1/go/role-acme-1",
    });
    const ingested = ingestOfferToInbox(offerToInboxJob(offer));
    assert.equal(ingested.created, true);
    assert.equal(ingested.job.labels.freehireSlug, "role-acme-1");
    assert.equal(ingested.job.externalIds.freehireSlug, "role-acme-1");
    const found = findInboxJobByFreehireSlug("role-acme-1");
    assert.ok(found);
    assert.equal(found.id, ingested.job.id);
  });
});

describe("freehire client", () => {
  it("unwraps envelope and retries 429", async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response("rate", {
          status: 429,
          headers: { "Retry-After": "0" },
        });
      }
      return new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const res = await freehireRequest({
      path: "/status",
      fetchImpl,
      maxRetries: 2,
    });
    assert.deepEqual(res.data, { ok: true });
    assert.equal(calls, 2);
  });

  it("throws FreehireApiError on 401", async () => {
    const fetchImpl = async () =>
      new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    await assert.rejects(
      () => freehireRequest({ path: "/auth/me", apiKey: "x", fetchImpl }),
      (err) => err instanceof FreehireApiError && err.status === 401,
    );
  });
});

describe("freehire profile map", () => {
  it("round-trips core fields", () => {
    const herald = freehireProfileToHerald({
      first_name: "Ada",
      last_name: "Lovelace",
      email: "ada@example.com",
      skills: ["go", "math"],
    });
    assert.equal(herald.firstName, "Ada");
    assert.equal(herald.email, "ada@example.com");
    assert.ok(herald.background.skills.includes("go"));
    const imp = heraldProfileToFreehireImport(herald);
    assert.equal(imp.first_name, "Ada");
    assert.equal(imp.email, "ada@example.com");
  });
});

describe("freehire sync conflicts", () => {
  it("parks both-side pipeline changes and resolves to local", async () => {
    setFreehireSettings({
      apiKey: "fhk_test",
      capabilities: {
        jobSource: false,
        pullPipeline: true,
        pushPipeline: true,
        pullProfile: false,
        pushProfile: false,
        pullCv: false,
        pushCv: false,
      },
    });

    const offer = freehireJobToOffer({
      public_slug: "sync-job-1",
      title: "Backend",
      company: "SyncCo",
      apply_url: "https://freehire.me/api/v1/go/sync-job-1",
    });
    const ingested = ingestOfferToInbox(offerToInboxJob(offer));
    await setJobStatus(ingested.job.id, "applied", { silent: true });

    // Seed sync link as previously aligned at inbox/empty notes.
    const { upsertSyncLink } = await import("../db.mjs");
    const prior = pipelineSyncPayload({ status: "inbox", note: "" });
    upsertSyncLink({
      provider: "freehire",
      entityType: "job",
      localId: String(ingested.job.id),
      remoteId: "sync-job-1",
      localHash: syncHash(prior),
      remoteHash: syncHash(prior),
    });

    /** @type {Array<{url: string, init?: RequestInit}>} */
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url: String(url), init });
      const u = String(url);
      if (u.includes("/me/tracking")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                public_slug: "sync-job-1",
                stage: "interview",
                notes: "remote note",
                job: {
                  public_slug: "sync-job-1",
                  title: "Backend",
                  company: "SyncCo",
                  apply_url: "https://freehire.me/api/v1/go/sync-job-1",
                },
              },
            ],
            meta: { total: 1, limit: 100, offset: 0 },
          }),
          { status: 200 },
        );
      }
      if (u.includes("/track") || u.includes("/save") || u.includes("/apply")) {
        return new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
        });
      }
      if (u.includes("/stage")) {
        return new Response(JSON.stringify({ data: { ok: true } }), {
          status: 200,
        });
      }
      return new Response(JSON.stringify({ data: {} }), { status: 200 });
    };

    const result = await runFreehireSync({ fetchImpl });
    assert.ok(result.conflictCount >= 1);
    const conflicts = listSyncConflicts({ provider: "freehire" });
    assert.ok(conflicts.length >= 1);
    assert.equal(conflicts[0].entityType, "job");

    // Local remains applied until resolve.
    const before = listInboxJobs({ includeDone: true }).find(
      (j) => j.id === ingested.job.id,
    );
    assert.equal(before.status, "applied");

    await resolveFreehireConflict(conflicts[0].id, "local", { fetchImpl });
    const link = getSyncLink("freehire", "job", String(ingested.job.id));
    assert.ok(link);
    assert.ok(calls.some((c) => c.url.includes("/track") || c.url.includes("/apply")));
  });
});

describe("freehire source", () => {
  it("ingests search hits", async () => {
    setFreehireSettings({
      capabilities: {
        jobSource: true,
        pullPipeline: false,
        pushPipeline: false,
        pullProfile: false,
        pushProfile: false,
        pullCv: false,
        pushCv: false,
      },
    });
    const fetchImpl = async () =>
      new Response(
        JSON.stringify({
          data: [
            {
              public_slug: "src-1",
              title: "SRE",
              company: "OpsCo",
              apply_url: "https://freehire.me/api/v1/go/src-1",
              location: "Remote",
            },
          ],
          meta: { total: 1, limit: 50, offset: 0 },
        }),
        { status: 200 },
      );

    const result = await runFreehireSource({ fetchImpl, limit: 10 });
    assert.equal(result.exitCode, 0);
    assert.equal(result.receipt.added, 1);
    assert.ok(findInboxJobByFreehireSlug("src-1"));
  });
});

describe("freehire auth test", () => {
  it("requires key", async () => {
    await assert.rejects(
      () => testFreehireConnection({ apiKey: "" }),
      (err) => err instanceof FreehireApiError,
    );
  });
});
