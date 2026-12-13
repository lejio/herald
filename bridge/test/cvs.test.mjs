import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  CvError,
  cvsDir,
  ensureCvDiskNames,
  getDefaultCv,
  libraryDiskName,
  listCvs,
  readCv,
  registerCv,
  removeCv,
  updateCv,
} from "../cvs.mjs";

let root;
let prev;

beforeEach(async () => {
  prev = process.env.PROJECT_X_DATA;
  root = await mkdtemp(join(tmpdir(), "px-cvs-"));
  process.env.PROJECT_X_DATA = root;
  delete process.env.CAREER_OPS_ROOT;
});

afterEach(async () => {
  if (prev === undefined) delete process.env.PROJECT_X_DATA;
  else process.env.PROJECT_X_DATA = prev;
  await rm(root, { recursive: true, force: true });
});

const b64 = (s) => Buffer.from(s).toString("base64");

describe("cv library", () => {
  it("starts empty", async () => {
    assert.deepEqual(await listCvs(), []);
    assert.equal(await getDefaultCv(), null);
    assert.equal(await readCv(), null);
  });

  it("makes the first CV the default and hides storage paths", async () => {
    const a = await registerCv({ name: "Ada.pdf", base64: b64("%PDF-a") });
    assert.equal(a.isDefault, true);
    assert.equal(a.label, "Ada");
    assert.equal(a.fileName, libraryDiskName({ label: "Ada", id: a.id, ext: ".pdf" }));
    assert.match(a.path || "", new RegExp(`${a.fileName}$`));
    assert.equal("file" in a, false);
    const b = await registerCv({
      name: "ada-ml.pdf",
      base64: b64("%PDF-b"),
      label: "ML",
      tags: ["ML", "ml", " research "],
    });
    assert.equal(b.isDefault, false);
    assert.deepEqual(b.tags, ["ml", "research"]);
    assert.equal(b.fileName, libraryDiskName({ label: "ML", id: b.id, ext: ".pdf" }));
    assert.equal((await listCvs()).length, 2);
    assert.equal((await readCv(b.id)).base64, b64("%PDF-b"));
    assert.equal((await readCv()).id, a.id);
  });

  it("switches the default, renames, and replaces the file", async () => {
    const a = await registerCv({ name: "a.pdf", base64: b64("a") });
    const b = await registerCv({ name: "b.pdf", base64: b64("b") });
    const renamed = await updateCv(b.id, { isDefault: true, label: "Backend" });
    assert.equal(renamed.fileName, libraryDiskName({ label: "Backend", id: b.id, ext: ".pdf" }));
    const list = await listCvs();
    assert.equal(list.find((c) => c.id === b.id).isDefault, true);
    assert.equal(list.find((c) => c.id === a.id).isDefault, false);
    assert.equal((await getDefaultCv()).label, "Backend");

    await updateCv(a.id, { name: "a2.docx", base64: b64("docx") });
    const read = await readCv(a.id);
    assert.equal(read.fileName, libraryDiskName({ label: a.label, id: a.id, ext: ".docx" }));
    assert.match(read.mime, /wordprocessingml/);
    await assert.rejects(updateCv(a.id, { label: "  " }), CvError);
  });

  it("migrates hex disk names to Person-Label.ext", async () => {
    const a = await registerCv({ name: "Ada.pdf", base64: b64("%PDF-a"), label: "Main CV" });
    const hex = `${a.id}.pdf`;
    const managed = libraryDiskName({ label: "Main CV", id: a.id, ext: ".pdf" });
    await rename(join(cvsDir(), a.fileName), join(cvsDir(), hex));
    await writeFile(
      join(cvsDir(), "index.json"),
      JSON.stringify({
        version: 1,
        cvs: [
          {
            id: a.id,
            label: "Main CV",
            fileName: "Old.pdf",
            mime: "application/pdf",
            size: 6,
            createdAt: a.createdAt,
            updatedAt: a.updatedAt,
            isDefault: true,
            favourite: true,
            tags: [],
            kind: "uploaded",
            origin: null,
            file: hex,
          },
        ],
      }),
    );
    const list = await listCvs();
    assert.equal(list[0].fileName, managed);
    assert.ok((await readdir(cvsDir())).includes(managed));
    assert.equal((await readCv(a.id)).base64, b64("%PDF-a"));
  });

  it("append id when Person-Label collides", async () => {
    const first = await registerCv({
      name: "a.pdf",
      base64: b64("%PDF-a"),
      label: "Backend",
    });
    assert.equal(first.fileName, "Backend.pdf");
    const second = await registerCv({
      name: "b.pdf",
      base64: b64("%PDF-b"),
      label: "Backend",
    });
    assert.equal(second.fileName, `Backend-${second.id}.pdf`);
  });

  it("ensureCvDiskNames remigrates on demand", async () => {
    const a = await registerCv({ name: "a.pdf", base64: b64("a"), label: "IoT" });
    const hex = `${a.id}.pdf`;
    await rename(join(cvsDir(), a.fileName), join(cvsDir(), hex));
    await writeFile(
      join(cvsDir(), "index.json"),
      JSON.stringify({
        version: 1,
        cvs: [{ ...a, file: hex, fileName: hex, path: undefined }],
      }),
    );
    // Strip public-only fields if any leaked — rewrite minimal record.
    await writeFile(
      join(cvsDir(), "index.json"),
      JSON.stringify({
        version: 1,
        cvs: [
          {
            id: a.id,
            label: "IoT",
            fileName: hex,
            mime: "application/pdf",
            size: 1,
            createdAt: a.createdAt,
            updatedAt: a.updatedAt,
            isDefault: true,
            favourite: true,
            tags: [],
            kind: "uploaded",
            origin: null,
            file: hex,
          },
        ],
      }),
    );
    await ensureCvDiskNames();
    const list = await listCvs();
    assert.equal(list[0].fileName, "IoT.pdf");
    assert.ok((await readdir(cvsDir())).includes("IoT.pdf"));
  });

  it("promotes another CV when the default is removed", async () => {
    const a = await registerCv({ name: "a.pdf", base64: b64("a") });
    await registerCv({ name: "b.pdf", base64: b64("b") });
    const rest = await removeCv(a.id);
    assert.equal(rest.length, 1);
    assert.equal(rest[0].isDefault, true);
    await assert.rejects(removeCv("nope"), CvError);
  });

  it("records kind and origin for generated CVs", async () => {
    const cv = await registerCv({
      name: "tailored.txt",
      base64: b64("hi"),
      kind: "generated",
      origin: { jobId: 5 },
    });
    assert.equal(cv.kind, "generated");
    assert.deepEqual(cv.origin, { jobId: 5 });
  });

  it("rejects unsupported and empty uploads", async () => {
    await assert.rejects(registerCv({ name: "x.exe", base64: b64("x") }), CvError);
    await assert.rejects(registerCv({ name: "x.pdf", base64: "" }), CvError);
  });

  it("migrates the legacy single resume once", async () => {
    await mkdir(join(root, "data", "resume"), { recursive: true });
    await writeFile(join(root, "data", "resume", "resume.pdf"), "%PDF-legacy");
    await writeFile(
      join(root, "data", "resume", "resume.json"),
      JSON.stringify({
        name: "Old.pdf",
        mime: "application/pdf",
        size: 11,
        updatedAt: new Date().toISOString(),
        file: "resume.pdf",
      }),
    );
    const list = await listCvs();
    assert.equal(list.length, 1);
    assert.equal(
      list[0].fileName,
      libraryDiskName({ label: "Main CV", id: list[0].id, ext: ".pdf" }),
    );
    assert.equal(list[0].isDefault, true);
    assert.equal((await readCv(list[0].id)).base64, b64("%PDF-legacy"));
    assert.equal((await listCvs()).length, 1);
  });
});

describe("libraryDiskName", () => {
  it("builds Person-Label.ext and appends id on collision", () => {
    assert.equal(
      libraryDiskName({
        fullName: "Ada Lovelace",
        label: "Backend API",
        id: "abc123",
        ext: ".pdf",
      }),
      "Ada-Lovelace-Backend-API.pdf",
    );
    assert.equal(
      libraryDiskName({
        fullName: "Ada Lovelace",
        label: "Backend API",
        id: "abc123",
        ext: ".pdf",
        taken: ["Ada-Lovelace-Backend-API.pdf"],
      }),
      "Ada-Lovelace-Backend-API-abc123.pdf",
    );
    assert.equal(libraryDiskName({ label: "Main CV", id: "x", ext: ".pdf" }), "Main-CV.pdf");
    assert.equal(libraryDiskName({ label: "  ", id: "x", ext: "docx" }), "CV.docx");
  });
});
