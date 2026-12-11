/**
 * A recipe is everything that turns the master CV into one particular CV:
 * which items are left out, how it is laid out and how long it may be.
 * It holds no career facts of its own.
 */

export const PAPERS = ["letter", "a4"];
export const FONTS = ["sans", "serif"];
export const ACCENTS = ["ink", "blue", "teal", "burgundy"];
/** 0 means "no page limit". */
export const MAX_PAGES = [0, 1, 2];

/** Countries whose default paper is US Letter. Everywhere else gets A4. */
const LETTER_COUNTRIES = /^(us|usa|united states|united states of america|ca|canada|mx|mexico|ph|philippines|cl|chile|co|colombia|cr|costa rica|ve|venezuela)$/i;

/** @param {Record<string, any> | null | undefined} profile */
export function defaultPaper(profile) {
  const country = String(profile?.address?.country || profile?.authorization?.workCountry || "").trim();
  return !country || LETTER_COUNTRIES.test(country) ? "letter" : "a4";
}

export function defaultRecipe(profile) {
  return {
    paper: defaultPaper(profile),
    font: "sans",
    accent: "ink",
    maxPages: 1,
    educationFirst: false,
    headline: null,
    summaryMode: "master",
    summaryText: "",
    hidden: [],
  };
}

const oneOf = (list, v, fallback) => (list.includes(v) ? v : fallback);

/**
 * @param {unknown} input
 * @param {Record<string, any> | null} [profile] used only for defaults
 */
export function normalizeRecipe(input, profile = null) {
  const base = defaultRecipe(profile);
  const r = input && typeof input === "object" && !Array.isArray(input) ? /** @type {Record<string, any>} */ (input) : {};
  const maxPages = Number(r.maxPages);
  return {
    paper: oneOf(PAPERS, r.paper, base.paper),
    font: oneOf(FONTS, r.font, base.font),
    accent: oneOf(ACCENTS, r.accent, base.accent),
    maxPages: MAX_PAGES.includes(maxPages) ? maxPages : base.maxPages,
    educationFirst: r.educationFirst === true,
    headline: typeof r.headline === "string" ? r.headline.trim().slice(0, 120) || null : null,
    summaryMode: oneOf(["master", "custom", "none"], r.summaryMode, "master"),
    summaryText: typeof r.summaryText === "string" ? r.summaryText.trim().slice(0, 1200) : "",
    hidden: [...new Set((Array.isArray(r.hidden) ? r.hidden : []).filter((x) => typeof x === "string").slice(0, 500))],
  };
}
