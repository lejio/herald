/**
 * Master CV: the one structured record of your career that every generated CV
 * is built from.
 *
 * A generated CV never holds its own copy of the facts. It is a recipe (what
 * to include, how to lay it out) applied to this record, so fixing a typo or
 * adding a role here flows into every CV you rebuild.
 *
 * Contact details and links are not stored here: they come from the Profile at
 * render time, so there is a single place to change your email.
 *
 * Stored at `<data>/data/cv-master.json`.
 */

import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { dataRoot } from "./paths.mjs";

export const MASTER_VERSION = 1;

const LIMITS = {
  summary: 1200,
  headline: 120,
  short: 160,
  credit: 500,
  date: 40,
  bullet: 500,
  details: 400,
  experience: 30,
  projects: 20,
  education: 10,
  skills: 20,
  skillItems: 60,
  certifications: 30,
  awards: 20,
  bullets: 20,
};

export const masterPath = () => join(dataRoot(), "data", "cv-master.json");

const str = (v, max = LIMITS.short) => (v == null ? "" : String(v).replace(/\s+/g, " ").trim().slice(0, max));
/** Like `str` but keeps single newlines (paragraph text). */
const text = (v, max) =>
  v == null
    ? ""
    : String(v)
        .replace(/\r/g, "")
        .replace(/[ \t]+/g, " ")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
        .slice(0, max);

function newId(prefix) {
  return `${prefix}${randomBytes(4).toString("hex")}`;
}

/** Keep a provided id when it is usable and unseen, otherwise mint one. */
function takeId(raw, prefix, seen) {
  let id = typeof raw === "string" && /^[a-zA-Z0-9_-]{1,40}$/.test(raw) ? raw : "";
  if (!id || seen.has(id)) {
    do id = newId(prefix);
    while (seen.has(id));
  }
  seen.add(id);
  return id;
}

const list = (v) => (Array.isArray(v) ? v : []);

function bullets(raw, seen) {
  return list(raw)
    .map((b) => ({ id: takeId(typeof b === "object" ? b?.id : "", "b", seen), text: str(typeof b === "string" ? b : b?.text, LIMITS.bullet) }))
    .filter((b) => b.text)
    .slice(0, LIMITS.bullets);
}

export function emptyMaster() {
  return {
    version: MASTER_VERSION,
    updatedAt: "",
    headline: "",
    summary: "",
    experience: [],
    projects: [],
    education: [],
    skills: [],
    certifications: [],
    awards: [],
  };
}

/**
 * Coerce anything (a stored file, an AI import, a client PATCH) into a valid
 * master. Unknown keys are dropped, ids are made unique, empty rows vanish.
 * @param {unknown} value
 */
export function normalizeMaster(value) {
  const out = emptyMaster();
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const v = /** @type {Record<string, any>} */ (value);
  const seen = new Set(["summary"]);

  out.updatedAt = str(v.updatedAt, 40);
  out.headline = str(v.headline, LIMITS.headline);
  out.summary = text(v.summary, LIMITS.summary);

  out.experience = list(v.experience)
    .slice(0, LIMITS.experience)
    .map((e) => ({
      id: takeId(e?.id, "x", seen),
      company: str(e?.company),
      role: str(e?.role),
      location: str(e?.location),
      start: str(e?.start, LIMITS.date),
      end: str(e?.end, LIMITS.date),
      current: e?.current === true,
      bullets: bullets(e?.bullets, seen),
    }))
    .filter((e) => e.company || e.role || e.bullets.length);

  out.projects = list(v.projects)
    .slice(0, LIMITS.projects)
    .map((p) => ({
      id: takeId(p?.id, "p", seen),
      name: str(p?.name),
      url: str(p?.url, 300),
      tech: str(p?.tech),
      bullets: bullets(p?.bullets, seen),
    }))
    .filter((p) => p.name || p.bullets.length);

  out.education = list(v.education)
    .slice(0, LIMITS.education)
    .map((e) => ({
      id: takeId(e?.id, "d", seen),
      school: str(e?.school),
      degree: str(e?.degree),
      field: str(e?.field),
      location: str(e?.location),
      graduation: str(e?.graduation, LIMITS.date),
      gpa: str(e?.gpa, 20),
      details: str(e?.details, LIMITS.details),
    }))
    .filter((e) => e.school || e.degree);

  out.skills = list(v.skills)
    .slice(0, LIMITS.skills)
    .map((s) => ({
      id: takeId(s?.id, "s", seen),
      category: str(s?.category, 60),
      items: (Array.isArray(s?.items) ? s.items : String(s?.items ?? "").split(","))
        .map((i) => str(i, 60))
        .filter(Boolean)
        .slice(0, LIMITS.skillItems),
    }))
    .filter((s) => s.items.length);

  for (const [key, prefix, max] of [
    ["certifications", "c", LIMITS.certifications],
    ["awards", "a", LIMITS.awards],
  ]) {
    out[key] = list(v[key])
      .slice(0, max)
      .map((c) => ({
        id: takeId(c?.id, prefix, seen),
        title: str(c?.title, LIMITS.credit),
        org: str(c?.org),
        year: str(c?.year, 20),
        detail: str(c?.detail, LIMITS.details),
      }))
      .filter((c) => c.title);
  }
  return out;
}

/** Everything the CV is built from, without volatile fields. */
function canonical(master) {
  const { updatedAt: _u, ...rest } = master;
  return rest;
}

/** Short fingerprint of the master's content. Changes whenever a fact changes. */
export function masterRev(master) {
  return createHash("sha1").update(JSON.stringify(canonical(normalizeMaster(master)))).digest("hex").slice(0, 10);
}

export function isMasterEmpty(master) {
  const m = normalizeMaster(master);
  return !(m.summary || m.experience.length || m.projects.length || m.education.length || m.skills.length);
}

/**
 * A starting point built from what the Profile already knows, so the user
 * does not retype education and skills. Not saved until they save it.
 * @param {Record<string, any>} profile
 */
export function seedMasterFromProfile(profile) {
  const p = profile || {};
  const bg = p.background || {};
  const seed = emptyMaster();
  seed.headline = str(p.headline, LIMITS.headline) || str(bg.currentTitle, LIMITS.headline);
  seed.summary = text(p.bio, LIMITS.summary);
  if (bg.currentTitle || bg.currentCompany) {
    seed.experience.push({
      id: "profile-job",
      company: str(bg.currentCompany),
      role: str(bg.currentTitle),
      location: "",
      start: "",
      end: "",
      current: true,
      bullets: [],
    });
  }
  seed.education = list(bg.education).map((e, i) => ({
    id: `profile-education-${i}`,
    school: str(e?.school),
    degree: str(e?.degree),
    field: str(e?.field),
    location: "",
    graduation: str(e?.graduation, LIMITS.date),
    gpa: str(e?.gpa, 20),
    details: "",
  }));
  if (list(bg.skills).length) {
    seed.skills.push({ id: "profile-skills", category: "Skills", items: bg.skills.map((s) => str(s, 60)).filter(Boolean) });
  }
  return normalizeMaster(seed);
}

/** Synchronous projection for existing synchronous profile/autofill consumers. */
export function readMasterSync() {
  try {
    return normalizeMaster(JSON.parse(readFileSync(masterPath(), "utf8")));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

/** @returns {Promise<{ master: ReturnType<typeof normalizeMaster>, exists: boolean }>} */
export async function readMaster() {
  try {
    const raw = JSON.parse(await readFile(masterPath(), "utf8"));
    return { master: normalizeMaster(raw), exists: true };
  } catch {
    return { master: emptyMaster(), exists: false };
  }
}

/**
 * Replace the master. The client always sends the whole document: it is small,
 * and a partial merge would make deletions ambiguous.
 * @param {unknown} input
 */
export async function writeMaster(input) {
  const master = normalizeMaster(input);
  master.updatedAt = new Date().toISOString();
  const file = masterPath();
  await mkdir(join(dataRoot(), "data"), { recursive: true });
  const tmp = `${file}.${process.pid}.${newId("tmp")}`;
  await writeFile(tmp, JSON.stringify(master, null, 2));
  await rename(tmp, file);
  return master;
}

export async function removeMaster() {
  await rm(masterPath(), { force: true });
}
