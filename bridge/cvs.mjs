/**
 * CV library: any number of CV variations, one of them the default.
 *
 * Files live in `<data>/data/cvs/<id>.<ext>` with a small `index.json` beside
 * them. Anything that produces a CV (an upload today, a tailored/generated CV
 * in the future) should go through `registerCv()` so it shows up in Profile.
 *
 * The old single resume (`<data>/data/resume/`) is migrated on first use.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { dataRoot } from "./paths.mjs";
import {
  MAX_RESUME_BYTES,
  ResumeError,
  readResume,
  removeResume,
  sanitizeFileName,
} from "./resume.mjs";

export const MAX_CVS = 30;
export const MAX_CV_BYTES = MAX_RESUME_BYTES;

export const CV_KINDS = ["uploaded", "generated"];

const MIME_BY_EXT = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".rtf": "application/rtf",
  ".txt": "text/plain",
};

export class CvError extends ResumeError {}

export const cvsDir = () => join(dataRoot(), "data", "cvs");
const indexPath = () => join(cvsDir(), "index.json");

/** @typedef {{ id: string, label: string, fileName: string, mime: string, size: number, createdAt: string, updatedAt: string, isDefault: boolean, tags: string[], kind: string, origin: Record<string, unknown> | null, file: string }} CvRecord */

/** @returns {Promise<CvRecord[]>} */
async function readIndex() {
  try {
    const parsed = JSON.parse(await readFile(indexPath(), "utf8"));
    return Array.isArray(parsed?.cvs) ? parsed.cvs : [];
  } catch {
    return [];
  }
}

async function hasIndex() {
  try {
    await stat(indexPath());
    return true;
  } catch {
    return false;
  }
}

/** @param {CvRecord[]} cvs */
async function writeIndex(cvs) {
  await mkdir(cvsDir(), { recursive: true });
  await writeFile(indexPath(), JSON.stringify({ version: 1, cvs }, null, 2));
}

function newId() {
  return randomBytes(5).toString("hex");
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 12);
}

/** Public shape: no storage file name. */
export function publicCv(cv) {
  if (!cv) return null;
  const { file: _file, ...rest } = cv;
  return rest;
}

/** Move the legacy single resume into the library (once). */
async function migrateLegacy() {
  if (await hasIndex()) return;
  /** @type {CvRecord[]} */
  const cvs = [];
  const legacy = await readResume().catch(() => null);
  if (legacy) {
    const ext = extname(legacy.name).toLowerCase() || ".pdf";
    const id = newId();
    const file = `${id}${ext}`;
    await mkdir(cvsDir(), { recursive: true });
    await writeFile(join(cvsDir(), file), Buffer.from(legacy.base64, "base64"));
    cvs.push({
      id,
      label: "Main CV",
      fileName: legacy.name,
      mime: legacy.mime,
      size: legacy.size,
      createdAt: legacy.updatedAt,
      updatedAt: legacy.updatedAt,
      isDefault: true,
      tags: [],
      kind: "uploaded",
      origin: { migratedFrom: "resume" },
      file,
    });
    await removeResume();
  }
  await writeIndex(cvs);
}

async function load() {
  await migrateLegacy();
  return readIndex();
}

export async function listCvs() {
  const cvs = await load();
  return cvs.map(publicCv);
}

function validateUpload({ name, base64 }) {
  const fileName = sanitizeFileName(name);
  const ext = extname(fileName).toLowerCase();
  const mime = MIME_BY_EXT[ext];
  if (!mime) throw new CvError("A CV must be a PDF, Word, RTF or text file.");
  if (typeof base64 !== "string" || !base64) throw new CvError("No file content received.");
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) throw new CvError("The file is empty.");
  if (bytes.length > MAX_CV_BYTES) throw new CvError("CV is too large (10 MB max).", 413);
  return { fileName, ext, mime, bytes };
}

/**
 * Add a CV to the library. This is the single entry point for every CV the
 * app ends up holding (uploads now, generated/tailored CVs later).
 * @param {{ name: string, base64: string, label?: string, tags?: string[], kind?: string, origin?: Record<string, unknown> | null, makeDefault?: boolean }} input
 */
export async function registerCv(input) {
  const cvs = await load();
  if (cvs.length >= MAX_CVS) throw new CvError(`You can keep up to ${MAX_CVS} CVs.`);
  const { fileName, ext, mime, bytes } = validateUpload(input);
  const id = newId();
  const file = `${id}${ext}`;
  await mkdir(cvsDir(), { recursive: true });
  await writeFile(join(cvsDir(), file), bytes);
  const now = new Date().toISOString();
  const makeDefault = input.makeDefault === true || cvs.length === 0;
  /** @type {CvRecord} */
  const record = {
    id,
    label: String(input.label ?? "").trim().slice(0, 80) || fileName.replace(/\.[^.]+$/, ""),
    fileName,
    mime,
    size: bytes.length,
    createdAt: now,
    updatedAt: now,
    isDefault: makeDefault,
    tags: cleanTags(input.tags),
    kind: CV_KINDS.includes(String(input.kind)) ? String(input.kind) : "uploaded",
    origin: input.origin && typeof input.origin === "object" ? input.origin : null,
    file,
  };
  const next = [...(makeDefault ? cvs.map((c) => ({ ...c, isDefault: false })) : cvs), record];
  await writeIndex(next);
  return publicCv(record);
}

export const addCv = registerCv;

function find(cvs, id) {
  const cv = cvs.find((c) => c.id === id);
  if (!cv) throw new CvError("CV not found.", 404);
  return cv;
}

/**
 * Update label / tags / default flag, and optionally replace the file.
 * @param {string} id
 * @param {{ label?: string, tags?: string[], isDefault?: boolean, name?: string, base64?: string }} patch
 */
export async function updateCv(id, patch) {
  const cvs = await load();
  const cv = find(cvs, id);
  if (patch.label !== undefined) {
    const label = String(patch.label).trim().slice(0, 80);
    if (!label) throw new CvError("Give the CV a name.");
    cv.label = label;
  }
  if (patch.tags !== undefined) cv.tags = cleanTags(patch.tags);
  if (patch.base64) {
    const { fileName, ext, mime, bytes } = validateUpload({
      name: patch.name || cv.fileName,
      base64: patch.base64,
    });
    const file = `${cv.id}${ext}`;
    await writeFile(join(cvsDir(), file), bytes);
    if (file !== cv.file) await rm(join(cvsDir(), cv.file), { force: true }).catch(() => {});
    Object.assign(cv, { file, fileName, mime, size: bytes.length });
  }
  cv.updatedAt = new Date().toISOString();
  if (patch.isDefault === true) {
    for (const c of cvs) c.isDefault = c.id === id;
  }
  await writeIndex(cvs);
  return publicCv(cv);
}

export async function removeCv(id) {
  const cvs = await load();
  const cv = find(cvs, id);
  await rm(join(cvsDir(), cv.file), { force: true }).catch(() => {});
  const rest = cvs.filter((c) => c.id !== id);
  if (cv.isDefault && rest.length) {
    const newest = [...rest].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    newest.isDefault = true;
  }
  await writeIndex(rest);
  return rest.map(publicCv);
}

/** CV metadata plus base64 bytes. Defaults to the default CV when no id. */
export async function readCv(id) {
  const cvs = await load();
  const cv = id ? cvs.find((c) => c.id === id) : cvs.find((c) => c.isDefault) || cvs[0];
  if (!cv) return null;
  try {
    const bytes = await readFile(join(cvsDir(), cv.file));
    return {
      ...publicCv(cv),
      name: cv.fileName,
      size: bytes.length,
      base64: bytes.toString("base64"),
    };
  } catch {
    return null;
  }
}

export async function getDefaultCv() {
  const cvs = await load();
  return publicCv(cvs.find((c) => c.isDefault) || cvs[0] || null);
}

/** Total bytes used by stored CV files. */
export async function cvsDiskUsage() {
  const cvs = await readIndex();
  return cvs.reduce((n, c) => n + (c.size || 0), 0);
}
