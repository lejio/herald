/**
 * CV library: any number of CV variations, one of them the default.
 *
 * Files live in `<data>/data/cvs/<Person>-<Label>.<ext>` (with `-<id>` only on
 * collision) beside `index.json`. Apply uploads use a separate generic
 * First-Last-CV name via cvUploadName.
 *
 * The old single resume (`<data>/data/resume/`) is migrated on first use.
 */

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileWords } from "../shared/cv-upload-name.mjs";
import { dataRoot } from "./paths.mjs";
import { getProfile } from "./profile.mjs";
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

/**
 * `favourite` marks the CVs offered first when applying. The default CV is
 * always a favourite. `origin` for a generated CV carries the recipe it was
 * built from (`{ type: "studio", recipe, masterRev }`) so it can be rebuilt.
 * @typedef {{ id: string, label: string, fileName: string, mime: string, size: number, createdAt: string, updatedAt: string, isDefault: boolean, favourite: boolean, tags: string[], kind: string, origin: Record<string, unknown> | null, file: string }} CvRecord
 */

function normalizeExt(ext) {
  let extension = String(ext ?? ".pdf").trim() || ".pdf";
  if (!extension.startsWith(".")) extension = `.${extension}`;
  if (!/^\.[A-Za-z0-9]{1,8}$/.test(extension)) return ".pdf";
  return extension.toLowerCase();
}

/**
 * App-managed basename for Finder / library storage.
 * Prefers `Person-Label.ext`; appends `-{id}` only when `taken` already has that name.
 * @param {{ label?: string, id?: string, ext?: string, fullName?: string, taken?: Iterable<string> | Set<string> }} opts
 */
export function libraryDiskName({ label, id, ext, fullName, taken } = {}) {
  const extension = normalizeExt(ext);
  const person = fileWords(fullName ?? "", { recaseCaps: true });
  const slug = fileWords(label ?? "") || "CV";
  const base = [person, slug].filter(Boolean).join("-") || "CV";
  const preferred = `${base}${extension}`;
  const takenSet =
    taken instanceof Set ? taken : new Set(taken ? [...taken] : []);
  if (!takenSet.has(preferred)) return preferred;
  const safeId = String(id ?? "").replace(/[^\w-]+/g, "") || "cv";
  return `${base}-${safeId}${extension}`;
}

function profileFullName(override) {
  if (override != null && String(override).trim()) return String(override).trim();
  try {
    const p = getProfile();
    return [p?.firstName, p?.lastName].filter(Boolean).join(" ");
  } catch {
    return "";
  }
}

/** @returns {Promise<CvRecord[]>} */
async function readIndex() {
  try {
    const parsed = JSON.parse(await readFile(indexPath(), "utf8"));
    // CVs saved before favourites existed all count as favourites, so the
    // Apply picker looks the same until the user curates it.
    return Array.isArray(parsed?.cvs)
      ? parsed.cvs.map((c) => ({
          ...c,
          favourite:
            c.favourite === undefined ? true : c.favourite === true || c.isDefault === true,
        }))
      : [];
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

// Rendering happens outside this lock. Only library reads and writes are
// serialized so a refresh cannot overwrite a concurrent rename or favourite.
let pendingLibraryOp = Promise.resolve();
function libraryOp(fn) {
  return (...args) => {
    const result = pendingLibraryOp.then(() => fn(...args));
    pendingLibraryOp = result.catch(() => {});
    return result;
  };
}

async function replaceFile(path, contents) {
  const tmp = `${path}.${newId()}.tmp`;
  try {
    await writeFile(tmp, contents);
    await rename(tmp, path);
  } finally {
    await rm(tmp, { force: true }).catch(() => {});
  }
}

/** @param {CvRecord[]} cvs */
async function writeIndex(cvs) {
  await mkdir(cvsDir(), { recursive: true });
  await replaceFile(indexPath(), JSON.stringify({ version: 1, cvs }, null, 2));
}

function newId() {
  return randomBytes(5).toString("hex");
}

function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  return [...new Set(tags.map((t) => String(t).trim().toLowerCase()).filter(Boolean))].slice(0, 12);
}

/** Public shape: hide internal storage basename; expose absolute path for Finder. */
export function publicCv(cv) {
  if (!cv) return null;
  const { file, ...rest } = cv;
  return {
    ...rest,
    path: file ? join(cvsDir(), file) : undefined,
  };
}

/**
 * Rename any library file whose basename is not the current managed name.
 * @param {CvRecord[]} cvs
 */
async function remigrateDiskNames(cvs) {
  const fullName = profileFullName();
  let changed = false;
  for (const cv of cvs) {
    if (!cv?.id || !cv.file) continue;
    const ext = normalizeExt(extname(cv.file) || ".pdf");
    const taken = new Set(cvs.filter((c) => c.id !== cv.id).map((c) => c.file));
    const next = libraryDiskName({
      label: cv.label,
      id: cv.id,
      ext,
      fullName,
      taken,
    });
    if (next === cv.file && cv.fileName === next) continue;
    if (next !== cv.file) {
      try {
        await rename(join(cvsDir(), cv.file), join(cvsDir(), next));
      } catch {
        continue;
      }
      cv.file = next;
    }
    cv.fileName = next;
    changed = true;
  }
  if (changed) await writeIndex(cvs);
  return cvs;
}

/** Move the legacy single resume into the library (once). */
async function migrateLegacy() {
  if (await hasIndex()) return;
  /** @type {CvRecord[]} */
  const cvs = [];
  const legacy = await readResume().catch(() => null);
  if (legacy) {
    const ext = normalizeExt(extname(legacy.name) || ".pdf");
    const id = newId();
    const label = "Main CV";
    const fullName = profileFullName();
    const file = libraryDiskName({ label, id, ext, fullName, taken: [] });
    await mkdir(cvsDir(), { recursive: true });
    await writeFile(join(cvsDir(), file), Buffer.from(legacy.base64, "base64"));
    cvs.push({
      id,
      label,
      fileName: file,
      mime: legacy.mime,
      size: legacy.size,
      createdAt: legacy.updatedAt,
      updatedAt: legacy.updatedAt,
      isDefault: true,
      favourite: true,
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
  const cvs = await readIndex();
  return remigrateDiskNames(cvs);
}

/** Boot-time remigration so Finder names update without opening the CV list. */
export const ensureCvDiskNames = libraryOp(async () => {
  return load();
});

export const listCvs = libraryOp(async () => {
  const cvs = await load();
  return cvs.map(publicCv);
});

function validateUpload({ name, base64 }) {
  const fileName = sanitizeFileName(name);
  const ext = normalizeExt(extname(fileName));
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
 * @param {{ name: string, base64: string, label?: string, tags?: string[], kind?: string, origin?: Record<string, unknown> | null, makeDefault?: boolean, favourite?: boolean, fullName?: string }} input
 */
export const registerCv = libraryOp(async (input) => {
  const cvs = await load();
  if (cvs.length >= MAX_CVS) throw new CvError(`You can keep up to ${MAX_CVS} CVs.`);
  const { fileName: rawName, ext, mime, bytes } = validateUpload(input);
  const id = newId();
  const label =
    String(input.label ?? "").trim().slice(0, 80) || rawName.replace(/\.[^.]+$/, "") || "CV";
  const fullName = profileFullName(input.fullName);
  const taken = new Set(cvs.map((c) => c.file));
  const file = libraryDiskName({ label, id, ext, fullName, taken });
  await mkdir(cvsDir(), { recursive: true });
  await writeFile(join(cvsDir(), file), bytes);
  const now = new Date().toISOString();
  const makeDefault = input.makeDefault === true || cvs.length === 0;
  /** @type {CvRecord} */
  const record = {
    id,
    label,
    fileName: file,
    mime,
    size: bytes.length,
    createdAt: now,
    updatedAt: now,
    isDefault: makeDefault,
    favourite: makeDefault || input.favourite !== false,
    tags: cleanTags(input.tags),
    kind: CV_KINDS.includes(String(input.kind)) ? String(input.kind) : "uploaded",
    origin: input.origin && typeof input.origin === "object" ? input.origin : null,
    file,
  };
  const next = [...(makeDefault ? cvs.map((c) => ({ ...c, isDefault: false })) : cvs), record];
  await writeIndex(next);
  return publicCv(record);
});

export const addCv = registerCv;

function find(cvs, id) {
  const cv = cvs.find((c) => c.id === id);
  if (!cv) throw new CvError("CV not found.", 404);
  return cv;
}

/**
 * Keep disk basename in sync with label/ext (rename when needed).
 * @param {CvRecord[]} cvs
 * @param {CvRecord} cv
 * @param {string} ext
 * @param {string} [fullName]
 */
async function syncDiskName(cvs, cv, ext, fullName) {
  const taken = new Set(cvs.filter((c) => c.id !== cv.id).map((c) => c.file));
  const next = libraryDiskName({
    label: cv.label,
    id: cv.id,
    ext,
    fullName: fullName ?? profileFullName(),
    taken,
  });
  if (next === cv.file) {
    cv.fileName = next;
    return;
  }
  const from = join(cvsDir(), cv.file);
  const to = join(cvsDir(), next);
  try {
    await rename(from, to);
  } catch {
    // If the old path is gone (fresh write already used `next`), ignore.
  }
  cv.file = next;
  cv.fileName = next;
}

/**
 * Update label / tags / default flag, and optionally replace the file.
 * @param {string} id
 * @param {{ label?: string, tags?: string[], isDefault?: boolean, favourite?: boolean, name?: string, base64?: string, origin?: Record<string, unknown> | null, fullName?: string }} patch
 */
export const updateCv = libraryOp(async (id, patch) => {
  const cvs = await load();
  const cv = find(cvs, id);
  if (patch.favourite === false && cv.isDefault) {
    throw new CvError("The default CV is always a favourite. Make another CV the default first.");
  }
  if (patch.label !== undefined) {
    const label = String(patch.label).trim().slice(0, 80);
    if (!label) throw new CvError("Give the CV a name.");
    cv.label = label;
  }
  if (patch.tags !== undefined) cv.tags = cleanTags(patch.tags);
  const namingName = profileFullName(patch.fullName);
  if (patch.base64) {
    const { ext, mime, bytes } = validateUpload({
      name: patch.name || cv.fileName,
      base64: patch.base64,
    });
    const taken = new Set(cvs.filter((c) => c.id !== cv.id).map((c) => c.file));
    const file = libraryDiskName({
      label: cv.label,
      id: cv.id,
      ext,
      fullName: namingName,
      taken,
    });
    await mkdir(cvsDir(), { recursive: true });
    await replaceFile(join(cvsDir(), file), bytes);
    if (file !== cv.file) await rm(join(cvsDir(), cv.file), { force: true }).catch(() => {});
    Object.assign(cv, { file, fileName: file, mime, size: bytes.length });
    // An explicit file upload replaces the generated document with a snapshot.
    if (cv.kind === "generated" && patch.origin === undefined) {
      cv.kind = "uploaded";
      cv.origin = null;
    }
  } else if (patch.label !== undefined || patch.fullName !== undefined) {
    await syncDiskName(cvs, cv, normalizeExt(extname(cv.file)), namingName);
  }
  if (patch.origin !== undefined) cv.origin = patch.origin && typeof patch.origin === "object" ? patch.origin : null;
  if (patch.favourite !== undefined) cv.favourite = patch.favourite === true;
  cv.updatedAt = new Date().toISOString();
  if (patch.isDefault === true) {
    for (const c of cvs) c.isDefault = c.id === id;
    cv.favourite = true;
  }
  await writeIndex(cvs);
  return publicCv(cv);
});

export const removeCv = libraryOp(async (id) => {
  const cvs = await load();
  const cv = find(cvs, id);
  await rm(join(cvsDir(), cv.file), { force: true }).catch(() => {});
  await rm(join(cvsDir(), `${cv.id}.text.json`), { force: true }).catch(() => {});
  const rest = cvs.filter((c) => c.id !== id);
  if (cv.isDefault && rest.length) {
    const newest = [...rest].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    newest.isDefault = true;
    newest.favourite = true;
  }
  await writeIndex(rest);
  return rest.map(publicCv);
});

/** CV metadata plus base64 bytes. Defaults to the default CV when no id. */
export const readCv = libraryOp(async (id) => {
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
});

export const getDefaultCv = libraryOp(async () => {
  const cvs = await load();
  return publicCv(cvs.find((c) => c.isDefault) || cvs[0] || null);
});

/** Total bytes used by stored CV files. */
export async function cvsDiskUsage() {
  const cvs = await readIndex();
  return cvs.reduce((n, c) => n + (c.size || 0), 0);
}
