import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  ResumeError,
  getResumeInfo,
  publicResume,
  readResume,
  removeResume,
  sanitizeFileName,
  saveResume,
} from "../resume.mjs";

let root;
let prev;

beforeEach(async () => {
  prev = process.env.PROJECT_X_DATA;
  root = await mkdtemp(join(tmpdir(), "px-resume-"));
  process.env.PROJECT_X_DATA = root;
  delete process.env.CAREER_OPS_ROOT;
});

afterEach(async () => {
  if (prev === undefined) delete process.env.PROJECT_X_DATA;
  else process.env.PROJECT_X_DATA = prev;
  await rm(root, { recursive: true, force: true });
});

const b64 = (s) => Buffer.from(s).toString("base64");

describe("resume storage", () => {
  it("sanitizes uploaded file names", () => {
    assert.equal(sanitizeFileName("../../etc/passwd"), "passwd");
    assert.equal(sanitizeFileName("C:\\x\\My Résumé.pdf"), "My R_sum_.pdf");
    assert.equal(sanitizeFileName(""), "resume");
  });

  it("has no resume by default", async () => {
    assert.equal(await getResumeInfo(), null);
    assert.equal(await readResume(), null);
  });

  it("saves, reads back and replaces a resume", async () => {
    const meta = await saveResume({ name: "Ada Lovelace.pdf", base64: b64("%PDF-1") });
    assert.equal(meta.mime, "application/pdf");
    const read = await readResume();
    assert.equal(read.name, "Ada Lovelace.pdf");
    assert.equal(Buffer.from(read.base64, "base64").toString(), "%PDF-1");

    await saveResume({ name: "cv.docx", base64: b64("docx") });
    const next = await readResume();
    assert.equal(next.name, "cv.docx");
    assert.match(next.mime, /wordprocessingml/);
  });

  it("rejects unsupported types and empty content", async () => {
    await assert.rejects(saveResume({ name: "x.exe", base64: b64("x") }), ResumeError);
    await assert.rejects(saveResume({ name: "x.pdf", base64: "" }), ResumeError);
  });

  it("removes the saved resume and hides file paths in the public shape", async () => {
    const meta = await saveResume({ name: "cv.pdf", base64: b64("x") });
    assert.equal("file" in publicResume(meta), false);
    await removeResume();
    assert.equal(await readResume(), null);
    assert.equal(publicResume(null), null);
  });
});
