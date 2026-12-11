/**
 * Saved resume for the apply flow.
 *
 * One file lives under `<data>/data/resume/` plus a small JSON sidecar. The
 * apply panel reads it as base64 and attaches it to application file inputs.
 */

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { dataRoot } from "./paths.mjs";

export const MAX_RESUME_BYTES = 10 * 1024 * 1024;

const MIME_BY_EXT = {
  ".pdf": "application/pdf",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".rtf": "application/rtf",
  ".txt": "text/plain",
};

export class ResumeError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function resumeDir() {
  return join(dataRoot(), "data", "resume");
}

const metaPath = () => join(resumeDir(), "resume.json");

/** Strip any path and unsafe characters from an uploaded file name. */
export function sanitizeFileName(name) {
  const base = basename(String(name ?? "").replace(/\\/g, "/"))
    .replace(/[^\w.\- ()]/g, "_")
    .replace(/^\.+/, "")
    .trim()
    .slice(0, 120);
  return base || "resume";
}

/** @returns {Promise<{ name: string, mime: string, size: number, updatedAt: string, file: string } | null>} */
export async function getResumeInfo() {
  try {
    const meta = JSON.parse(await readFile(metaPath(), "utf8"));
    if (!meta?.file || !meta?.name) return null;
    return meta;
  } catch {
    return null;
  }
}

/** Resume metadata plus base64 bytes, or null when none is saved. */
export async function readResume() {
  const meta = await getResumeInfo();
  if (!meta) return null;
  try {
    const bytes = await readFile(join(resumeDir(), meta.file));
    return {
      name: meta.name,
      mime: meta.mime,
      size: bytes.length,
      updatedAt: meta.updatedAt,
      base64: bytes.toString("base64"),
    };
  } catch {
    return null;
  }
}

/**
 * Save (replace) the resume from base64 content.
 * @param {{ name: string, base64: string }} input
 */
export async function saveResume({ name, base64 }) {
  const clean = sanitizeFileName(name);
  const ext = extname(clean).toLowerCase();
  const mime = MIME_BY_EXT[ext];
  if (!mime) {
    throw new ResumeError("Resume must be a PDF, Word, RTF or text file.");
  }
  if (typeof base64 !== "string" || !base64) {
    throw new ResumeError("No file content received.");
  }
  const bytes = Buffer.from(base64, "base64");
  if (!bytes.length) throw new ResumeError("The file is empty.");
  if (bytes.length > MAX_RESUME_BYTES) {
    throw new ResumeError("Resume is too large (10 MB max).", 413);
  }

  await mkdir(resumeDir(), { recursive: true });
  const previous = await getResumeInfo();
  const file = `resume${ext}`;
  await writeFile(join(resumeDir(), file), bytes);
  if (previous && previous.file !== file) {
    await rm(join(resumeDir(), previous.file), { force: true }).catch(() => {});
  }
  const meta = {
    name: clean,
    mime,
    size: bytes.length,
    updatedAt: new Date().toISOString(),
    file,
  };
  await writeFile(metaPath(), JSON.stringify(meta, null, 2));
  return meta;
}

export async function removeResume() {
  const meta = await getResumeInfo();
  if (meta) await rm(join(resumeDir(), meta.file), { force: true }).catch(() => {});
  await rm(metaPath(), { force: true }).catch(() => {});
}

/** Public shape (no file path) for API responses. */
export function publicResume(meta) {
  if (!meta) return null;
  return { name: meta.name, mime: meta.mime, size: meta.size, updatedAt: meta.updatedAt };
}
