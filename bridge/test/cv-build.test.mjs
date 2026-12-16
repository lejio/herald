import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { buildCv, rebuildCv, saveGeneratedCv, staleCvIds } from "../cv-build.mjs";
import { emptyMaster, masterRev, normalizeMaster } from "../cv-master.mjs";
import { getDefaultCv, listCvs, readCv, registerCv, removeCv, updateCv } from "../cvs.mjs";

let root;
let prev;

beforeEach(async () => {
  prev = process.env.HERALD_DATA;
  root = await mkdtemp(join(tmpdir(), "px-cvbuild-"));
  process.env.HERALD_DATA = root;
  delete process.env.CAREER_OPS_ROOT;
});

afterEach(async () => {
  if (prev === undefined) delete process.env.HERALD_DATA;
  else process.env.HERALD_DATA = prev;
  await rm(root, { recursive: true, force: true });
});

const profile = { firstName: "Ada", lastName: "Lovelace" };
const master = normalizeMaster({ summary: "Hi", experience: [{ company: "Acme", bullets: ["Did it"] }] });

/** A renderer that records what it was asked to print. */
function fakeRender() {
  const calls = [];
  const render = async (doc, opts) => {
    calls.push({ doc, opts });
    return { pdf: Buffer.from(`%PDF-${calls.length}`), report: { engine: "fake", pages: 1, fits: true, maxPages: opts.maxPages, dropped: [] } };
  };
  return { render, calls };
}

describe("buildCv", () => {
  it("refuses an empty master and a recipe that hides everything", async () => {
    const { render } = fakeRender();
    await assert.rejects(buildCv({ profile, master: emptyMaster() }, { render }), /master CV first/);
    const everything = normalizeMaster({ experience: [{ id: "x1", company: "A", bullets: [] }] });
    await assert.rejects(buildCv({ profile, master: everything, recipe: { hidden: ["x1"] } }, { render }), /Everything is hidden/);
  });

  it("defaults to a one-page budget and passes the recipe through", async () => {
    const { render, calls } = fakeRender();
    const built = await buildCv({ profile, master }, { render });
    assert.equal(calls[0].opts.maxPages, 1);
    assert.equal(built.recipe.maxPages, 1);
    assert.equal(built.masterRev, masterRev(master));
    await buildCv({ profile, master, recipe: { maxPages: 2, paper: "a4" } }, { render });
    assert.equal(calls[1].opts.maxPages, 2);
    assert.equal(calls[1].doc.paper, "a4");
  });
});

describe("studio CVs in the library", () => {
  it("saves a generated favourite that remembers its recipe and master", async () => {
    const { render } = fakeRender();
    const { cv, report } = await saveGeneratedCv({ profile, master, label: "Backend", recipe: { maxPages: 1, hidden: [] } }, { render });
    assert.equal(report.pages, 1);
    assert.equal(cv.kind, "generated");
    assert.equal(cv.favourite, true);
    assert.equal(cv.fileName, "Ada-Lovelace-Backend.pdf");
    assert.equal(cv.origin.type, "studio");
    assert.equal(cv.origin.masterRev, masterRev(master));
    assert.equal(cv.origin.recipe.maxPages, 1);
    assert.equal((await readCv(cv.id)).base64, Buffer.from("%PDF-1").toString("base64"));
  });

  it("rebuilds in place from the new master, keeping label, tags and default", async () => {
    const { render, calls } = fakeRender();
    const { cv } = await saveGeneratedCv({ profile, master, label: "Backend" }, { render });
    await updateCv(cv.id, { tags: ["go"], isDefault: true });

    const changed = normalizeMaster({ ...master, summary: "Different" });
    assert.deepEqual(staleCvIds(await listCvs(), changed), [cv.id]);
    assert.deepEqual(staleCvIds(await listCvs(), master), []);

    const res = await rebuildCv(cv.id, { profile, master: changed }, { render });
    assert.equal(res.cvs.length, 1);
    assert.equal(res.cv.label, "Backend");
    assert.deepEqual(res.cv.tags, ["go"]);
    assert.equal(res.cv.isDefault, true);
    assert.equal(res.cv.origin.masterRev, masterRev(changed));
    assert.equal(calls.length, 2);
    assert.equal(calls[1].doc.summary.text, "Different");
    assert.deepEqual(staleCvIds(await listCvs(), changed), []);
    assert.equal((await readCv(cv.id)).base64, Buffer.from("%PDF-2").toString("base64"));
  });

  it("re-saves an existing studio CV with a new recipe instead of adding another", async () => {
    const { render, calls } = fakeRender();
    const { cv } = await saveGeneratedCv({ profile, master, label: "Backend", recipe: { maxPages: 1 } }, { render });
    const res = await saveGeneratedCv({ profile, master, label: "Backend v2", recipe: { maxPages: 2 }, replaceId: cv.id }, { render });
    assert.equal((await listCvs()).length, 1);
    assert.equal(res.cv.id, cv.id);
    assert.equal(res.cv.label, "Backend v2");
    assert.equal(res.cv.origin.recipe.maxPages, 2);
    assert.equal(calls[1].opts.maxPages, 2);
    const up = await registerCv({ name: "mine.pdf", base64: Buffer.from("%PDF-up").toString("base64") });
    await assert.rejects(saveGeneratedCv({ profile, master, replaceId: up.id }, { render }), /made in the studio/);
  });

  it("keeps the saved PDF when the master or profile changed after preview", async () => {
    const { render, calls } = fakeRender();
    const preview = await buildCv({ profile, master, recipe: { maxPages: 1 } }, { render });
    const { cv } = await saveGeneratedCv({ profile, master, label: "Backend" }, { render });
    const original = (await readCv(cv.id)).base64;
    const newerMaster = normalizeMaster({ ...master, summary: "New work" });

    await assert.rejects(
      saveGeneratedCv({ profile, master: newerMaster, replaceId: cv.id, expectedSourceRev: preview.sourceRev }, { render }),
      (err) => err.status === 409 && /changed since this preview/.test(err.message),
    );
    await assert.rejects(
      saveGeneratedCv({ profile: { ...profile, website: "https://example.com" }, master, replaceId: cv.id, expectedSourceRev: preview.sourceRev }, { render }),
      (err) => err.status === 409,
    );
    assert.equal((await readCv(cv.id)).base64, original);
    assert.equal(calls.length, 2, "rejected saves must not render or replace the file");
  });

  it("rebuilds a tailored CV without losing the job link or bypassing the fact gate", async () => {
    const { render } = fakeRender();
    const source = normalizeMaster({ summary: "Reduced costs by 20%." });
    const { cv } = await saveGeneratedCv({
      profile, master: source, tailoring: { jobId: 42 },
      recipe: { summaryMode: "custom", summaryText: "Cut costs by 20%." },
    }, { render });
    const changed = normalizeMaster({ ...source, headline: "Engineer" });
    assert.deepEqual(staleCvIds(await listCvs(), changed), [cv.id]);
    const refreshed = await rebuildCv(cv.id, { profile, master: changed }, { render });
    assert.equal(refreshed.cv.origin.type, "tailored");
    assert.equal(refreshed.cv.origin.jobId, 42);
    const previous = (await readCv(cv.id)).base64;
    await assert.rejects(
      rebuildCv(cv.id, { profile, master: normalizeMaster({ summary: "Builds tools." }) }, { render }),
      /metrics that are missing/,
    );
    assert.equal((await readCv(cv.id)).base64, previous);
  });

  it("treats an uploaded replacement as a snapshot", async () => {
    const { render } = fakeRender();
    const { cv } = await saveGeneratedCv({ profile, master }, { render });
    const replacement = await updateCv(cv.id, { name: "replacement.pdf", base64: Buffer.from("%PDF-upload").toString("base64") });
    assert.equal(replacement.kind, "uploaded");
    assert.deepEqual(staleCvIds(await listCvs(), emptyMaster()), []);
  });

  it("will not rebuild an upload", async () => {
    const up = await registerCv({ name: "mine.pdf", base64: Buffer.from("%PDF-up").toString("base64") });
    await assert.rejects(rebuildCv(up.id, { profile, master }, { render: fakeRender().render }), /made in the studio/);
    await assert.rejects(rebuildCv("nope", { profile, master }, { render: fakeRender().render }), /not found/i);
  });
});

describe("favourites", () => {
  const pdf = (s) => Buffer.from(s).toString("base64");

  it("makes new CVs favourites, and the default always one", async () => {
    const a = await registerCv({ name: "a.pdf", base64: pdf("a") });
    const b = await registerCv({ name: "b.pdf", base64: pdf("b"), favourite: false });
    assert.equal(a.favourite, true);
    assert.equal(b.favourite, false);
    await updateCv(b.id, { isDefault: true });
    const list = await listCvs();
    assert.equal(list.find((c) => c.id === b.id).favourite, true);
  });

  it("refuses to un-favourite the default, but lets any other go", async () => {
    const a = await registerCv({ name: "a.pdf", base64: pdf("a") });
    const b = await registerCv({ name: "b.pdf", base64: pdf("b") });
    await assert.rejects(updateCv(a.id, { favourite: false }), /default CV is always a favourite/);
    assert.equal((await updateCv(b.id, { favourite: false })).favourite, false);
    assert.equal((await updateCv(b.id, { favourite: true })).favourite, true);
  });

  it("treats CVs saved before favourites existed as favourites", async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const dir = join(root, "data", "cvs");
    await mkdir(dir, { recursive: true });
    const rec = (id, isDefault) => ({ id, label: id, fileName: `${id}.pdf`, mime: "application/pdf", size: 1, createdAt: "2026-01-01", updatedAt: "2026-01-01", isDefault, tags: [], kind: "uploaded", origin: null, file: `${id}.pdf` });
    await writeFile(join(dir, "index.json"), JSON.stringify({ version: 1, cvs: [rec("old1", true), rec("old2", false)] }));
    assert.deepEqual((await listCvs()).map((c) => c.favourite), [true, true]);
  });

  it("promotes a favourite when the default is deleted", async () => {
    const a = await registerCv({ name: "a.pdf", base64: pdf("a") });
    const b = await registerCv({ name: "b.pdf", base64: pdf("b"), favourite: false });
    await removeCv(a.id);
    const def = await getDefaultCv();
    assert.equal(def.id, b.id);
    assert.equal(def.favourite, true);
  });
});
