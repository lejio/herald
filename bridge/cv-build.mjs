/**
 * Build CVs from the master and keep them in the library.
 *
 * A generated CV is stored like any other (so Apply mode can attach it), but
 * its `origin` remembers the recipe and the master revision it was built from.
 * That is what lets "rebuild" refresh it after the master changes.
 */

import { createHash } from "node:crypto";
import { personalFields } from "../shared/cv-personal.mjs";
import { verifyCvFacts } from "./cv-facts.mjs";
import { CvError, listCvs, readCv, registerCv, updateCv } from "./cvs.mjs";
import { masterRev, isMasterEmpty } from "./cv-master.mjs";
import { renderCvPdf } from "./cv-pdf.mjs";
import { normalizeRecipe } from "./cv-recipe.mjs";
import { composeDoc } from "./cv-render.mjs";

export const STUDIO_ORIGIN = "studio";

export function cvContactRev(profile) {
  return createHash("sha256").update(JSON.stringify(personalFields(profile))).digest("hex").slice(0, 16);
}

function recipeOrigin(built, profile) {
  return {
    recipe: built.recipe,
    masterRev: built.masterRev,
    contactRev: cvContactRev(profile),
    report: built.report,
  };
}

/** Fingerprint every input that can change the rendered PDF. */
export function cvSourceRev({ profile, master, recipe }) {
  return createHash("sha256")
    .update(JSON.stringify({ profile, masterRev: masterRev(master), recipe: normalizeRecipe(recipe, profile) }))
    .digest("hex")
    .slice(0, 16);
}

/** Extension hint only — `registerCv` / `updateCv` own the managed disk basename. */
function fileNameFor(_profile, _label) {
  return "CV.pdf";
}

function fullNameFrom(profile) {
  return [profile?.firstName, profile?.lastName].filter(Boolean).join(" ");
}

/**
 * Compose and render. Throws a CvError (400) when there is nothing to print.
 * @param {{ profile: Record<string, any>, master: Record<string, any>, recipe?: unknown }} input
 * @param {{ render?: typeof renderCvPdf, [k: string]: any }} [deps]
 */
export async function buildCv({ profile, master, recipe }, deps = {}) {
  const r = normalizeRecipe(recipe, profile);
  if (isMasterEmpty(master)) {
    throw new CvError("Add your experience, education or skills to the master CV first.");
  }
  const doc = composeDoc({ profile, master, recipe: r });
  if (!doc.summary && !doc.sections.length) {
    throw new CvError("Everything is hidden. Include at least one section.");
  }
  const { render = renderCvPdf, ...rest } = deps;
  const { pdf, report } = await render(doc, { maxPages: r.maxPages }, rest);
  return { pdf, report, recipe: r, masterRev: masterRev(master), sourceRev: cvSourceRev({ profile, master, recipe: r }) };
}

/**
 * Build a CV and add it to the library as a generated favourite, or, with
 * `replaceId`, re-save an existing studio CV with a new recipe.
 * @param {{ profile: Record<string, any>, master: Record<string, any>, recipe?: unknown, label?: string, favourite?: boolean, makeDefault?: boolean, replaceId?: string, expectedSourceRev?: string, tailoring?: Record<string, unknown> }} input
 */
export async function saveGeneratedCv(input, deps = {}) {
  if (input.expectedSourceRev && input.expectedSourceRev !== cvSourceRev(input)) {
    throw new CvError("The master CV or profile changed since this preview. Review the refreshed PDF and save again.", 409);
  }
  const built = await buildCv(input, deps);
  const label = String(input.label ?? "").trim().slice(0, 80) || "Generated CV";
  const source = recipeOrigin(built, input.profile);
  const origin = input.tailoring
    ? { ...input.tailoring, ...source, type: "tailored", fitReport: built.report }
    : { ...source, type: STUDIO_ORIGIN };
  if (input.replaceId) {
    const existing = await readCv(input.replaceId);
    if (!existing) throw new CvError("CV not found.", 404);
    if (existing.origin?.type !== STUDIO_ORIGIN) throw new CvError("Only CVs made in the studio can be replaced.");
    const cv = await updateCv(input.replaceId, {
      label,
      name: fileNameFor(input.profile, label),
      base64: built.pdf.toString("base64"),
      origin,
      fullName: fullNameFrom(input.profile),
    });
    return { cv, report: built.report };
  }
  const cv = await registerCv({
    name: fileNameFor(input.profile, label),
    base64: built.pdf.toString("base64"),
    label,
    kind: "generated",
    favourite: input.favourite !== false,
    makeDefault: input.makeDefault === true,
    origin,
    fullName: fullNameFrom(input.profile),
  });
  return { cv, report: built.report };
}

/**
 * Re-render a generated CV from the current master, keeping its label, tags and
 * place in the library. Uploaded CVs have no recipe and cannot be rebuilt.
 * @param {string} id
 * @param {{ profile: Record<string, any>, master: Record<string, any> }} input
 */
export async function rebuildCv(id, { profile, master }, deps = {}) {
  const existing = await readCv(id);
  if (!existing) throw new CvError("CV not found.", 404);
  const { cv, report } = await rebuildSavedCv(existing, { profile, master }, deps);
  return { cv, report, cvs: await listCvs() };
}

async function rebuildSavedCv(existing, { profile, master }, deps) {
  const origin = existing.origin;
  if (!hasSavedRecipe(existing)) {
    throw new CvError("Only CVs made in the studio or tailored to a job can be rebuilt.");
  }
  if (origin.type === "tailored" && origin.recipe.summaryMode === "custom") {
    const facts = verifyCvFacts({ summary: origin.recipe.summaryText }, master);
    if (!facts.ok) throw new CvError("The tailored summary contains metrics that are missing from Master CV.");
  }
  const built = await buildCv({ profile, master, recipe: origin.recipe }, deps);
  const refreshedOrigin = { ...origin, ...recipeOrigin(built, profile) };
  if (origin.type === "tailored") refreshedOrigin.fitReport = built.report;
  const cv = await updateCv(existing.id, {
    name: fileNameFor(profile, existing.label),
    base64: built.pdf.toString("base64"),
    origin: refreshedOrigin,
    fullName: fullNameFrom(profile),
  });
  return { cv, report: built.report };
}

function hasSavedRecipe(cv) {
  return cv.kind === "generated" && cv.origin?.recipe &&
    (cv.origin.type === STUDIO_ORIGIN || cv.origin.type === "tailored");
}

/** Recipe-backed CVs whose master or contact details have changed. */
export function staleCvIds(cvs, master, profile) {
  const rev = masterRev(master);
  const contactRev = profile && cvContactRev(profile);
  return cvs
    .filter((cv) => hasSavedRecipe(cv) &&
      (cv.origin.masterRev !== rev || (contactRev && cv.origin.contactRev !== contactRev)))
    .map((cv) => cv.id);
}

/** Refresh PDFs in place. A failed render keeps the previous PDF available for retry. */
export async function refreshSavedCvs({ profile, master }) {
  const cvs = await listCvs();
  const stale = new Set(staleCvIds(cvs, master, profile));
  for (const cv of cvs) {
    if (!stale.has(cv.id)) continue;
    try {
      await rebuildSavedCv(cv, { profile, master });
    } catch (err) {
      console.warn(`[bridge] Could not refresh CV ${cv.id}: ${err?.message || err}`);
    }
  }
  return stale.size ? listCvs() : cvs;
}
