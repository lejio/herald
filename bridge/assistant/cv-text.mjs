/**
 * Plain-text extraction for CVs so the assistant can read them.
 *
 * Text is cached beside the CV (`<id>.text.json`) and invalidated whenever the
 * CV record's `updatedAt` changes. Legacy `.doc` files can't be read.
 */

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { cvsDir, readCv } from "../cvs.mjs";

export const MAX_CV_TEXT = 30_000;

const cachePath = (id) => join(cvsDir(), `${id}.text.json`);

/** Crude but dependable RTF -> text. */
export function rtfToText(rtf) {
  return String(rtf)
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\'[0-9a-f]{2}/gi, "")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function extract(cv) {
  const ext = extname(cv.name || "").toLowerCase();
  const bytes = Buffer.from(cv.base64, "base64");
  if (ext === ".txt") return bytes.toString("utf8");
  if (ext === ".rtf") return rtfToText(bytes.toString("utf8"));
  if (ext === ".pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    return Array.isArray(text) ? text.join("\n") : String(text || "");
  }
  if (ext === ".docx") {
    const mammoth = (await import("mammoth")).default;
    const { value } = await mammoth.extractRawText({ buffer: bytes });
    return value || "";
  }
  return null;
}

/**
 * @param {string} [id] CV id; the default CV when omitted.
 * @returns {Promise<{ id: string, label: string, fileName: string, text: string, truncated: boolean } | { id: string, label: string, error: string } | null>}
 */
export async function getCvText(id) {
  const cv = await readCv(id);
  if (!cv) return null;
  const base = { id: cv.id, label: cv.label, fileName: cv.fileName };
  try {
    const cached = JSON.parse(await readFile(cachePath(cv.id), "utf8"));
    if (cached?.updatedAt === cv.updatedAt && typeof cached.text === "string") {
      return finish(base, cached.text);
    }
  } catch {
    /* no cache */
  }
  let text;
  try {
    text = await extract(cv);
  } catch (err) {
    return { ...base, error: `Couldn't read this CV: ${err?.message || err}` };
  }
  if (text == null) {
    return { ...base, error: "This file type can't be read (legacy .doc). Upload a PDF, DOCX or text version." };
  }
  text = text.replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  try {
    await mkdir(cvsDir(), { recursive: true });
    await writeFile(cachePath(cv.id), JSON.stringify({ updatedAt: cv.updatedAt, text }));
  } catch {
    /* cache is best effort */
  }
  return finish(base, text);
}

function finish(base, text) {
  if (!text.trim()) {
    return { ...base, error: "No text found in this CV (it may be a scanned image)." };
  }
  return { ...base, text: text.slice(0, MAX_CV_TEXT), truncated: text.length > MAX_CV_TEXT };
}

/** Drop the cached text of a CV (called when a CV is removed). */
export async function dropCvTextCache(id) {
  await rm(cachePath(id), { force: true }).catch(() => {});
}
