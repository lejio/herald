/**
 * Employer-facing CV filename for apply uploads.
 * Library disk names are managed separately; this is the generic name sent to the ATS.
 */

/**
 * @param {string} s
 * @param {{ recaseCaps?: boolean }} [opts]
 */
export function fileWords(s, { recaseCaps = false } = {}) {
  return String(s ?? "")
    .normalize("NFD")
    .replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, "$1")
    .normalize("NFC")
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter(Boolean)
    .map((w) =>
      recaseCaps && w.length >= 2 && /\p{Lu}/u.test(w) && !/\p{Ll}/u.test(w)
        ? w[0] + w.slice(1).toLowerCase()
        : w,
    )
    .join("-");
}

/** @param {string} role */
export function shortRole(role) {
  const withoutCompany = String(role ?? "").split(/\s+@\s+|\s+at\s+(?=[A-Z])/)[0];
  return withoutCompany
    .replace(/\s*\([^()]*\)/g, "")
    .split(/\s*(?:,|\(|\s[-–—|·•]\s)/)[0]
    .trim();
}

/**
 * Generic `First-Last-CV.pdf` (or .docx etc). Role is ignored when present.
 * @param {{ fullName?: string, role?: string, ext?: string }} [opts]
 */
export function cvUploadName({ fullName, ext } = {}) {
  let extension = String(ext ?? ".pdf").trim() || ".pdf";
  if (!extension.startsWith(".")) extension = `.${extension}`;
  // Never trust a weird multi-dot name from the library for the suffix.
  if (!/^\.[A-Za-z0-9]{1,8}$/.test(extension)) extension = ".pdf";
  const base = [fileWords(fullName ?? "", { recaseCaps: true }), "CV"].filter(Boolean).join("-");
  return `${base || "CV"}${extension}`;
}
