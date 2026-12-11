/**
 * Job-search preferences (the Preferences page) in a shape the assistant can
 * read and change. They live in the portals document as title/location/salary
 * filters and a max posting age.
 */

import { listPortals, updateFilters } from "../portals.mjs";

/** Friendly name -> where it lives. */
export const PREF_LISTS = {
  titlesMustMatch: ["title_filter", "positive"],
  titlesExclude: ["title_filter", "negative"],
  seniority: ["title_filter", "seniority_boost"],
  locationsAllow: ["location_filter", "allow"],
  locationsAlwaysAllow: ["location_filter", "always_allow"],
  locationsBlock: ["location_filter", "block"],
};
export const PREF_NUMBERS = ["minSalaryUSD", "maxPostingAgeDays"];

const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const strings = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);

/** Read the preferences from a portals document. */
export function toFriendly(portals) {
  const out = {};
  for (const [name, [group, key]] of Object.entries(PREF_LISTS)) {
    out[name] = strings(portals?.[group]?.[key]);
  }
  out.minSalaryUSD = Number(portals?.salary_filter?.min) || 0;
  out.maxPostingAgeDays = portals?.max_posting_age_days ?? null;
  return out;
}

export async function getPreferences() {
  return toFriendly(await listPortals());
}

/**
 * Strictly check a patch. List fields take { add?, remove?, set? } (arrays of
 * strings); numbers take a non-negative number, or null to clear.
 * @returns {string[]} problems
 */
export function preferencesPatchProblems(patch) {
  if (!isObj(patch) || !Object.keys(patch).length) return ["patch must be a non-empty object"];
  const problems = [];
  for (const [k, v] of Object.entries(patch)) {
    if (k in PREF_LISTS) {
      if (!isObj(v)) {
        problems.push(`"${k}" must be an object like {"add":[...]} / {"remove":[...]} / {"set":[...]}`);
        continue;
      }
      for (const [op, list] of Object.entries(v)) {
        if (!["add", "remove", "set"].includes(op)) problems.push(`"${k}.${op}" isn't valid; use add, remove or set`);
        else if (!Array.isArray(list) || !list.every((x) => typeof x === "string")) problems.push(`"${k}.${op}" must be an array of strings`);
      }
      if (!Object.keys(v).length) problems.push(`"${k}" has no add, remove or set`);
    } else if (PREF_NUMBERS.includes(k)) {
      if (v !== null && !(typeof v === "number" && Number.isFinite(v) && v >= 0)) {
        problems.push(`"${k}" must be a non-negative number${k === "maxPostingAgeDays" ? " (or null for no limit)" : ""}`);
      }
    } else {
      problems.push(
        `"${k}" isn't a preference. Valid: ${[...Object.keys(PREF_LISTS), ...PREF_NUMBERS].join(", ")}`,
      );
    }
  }
  return problems;
}

function applyList(current, ops) {
  let list = ops.set ? strings(ops.set) : [...current];
  if (ops.remove) {
    const drop = new Set(strings(ops.remove).map((x) => x.toLowerCase()));
    list = list.filter((x) => !drop.has(x.toLowerCase()));
  }
  if (ops.add) {
    const have = new Set(list.map((x) => x.toLowerCase()));
    for (const x of strings(ops.add)) {
      if (!have.has(x.toLowerCase())) {
        have.add(x.toLowerCase());
        list.push(x);
      }
    }
  }
  return list;
}

/** Validate then save a patch. Returns the preferences after saving. */
export async function applyPreferencesPatch(patch) {
  const problems = preferencesPatchProblems(patch);
  if (problems.length) throw Object.assign(new Error(`Can't apply that change: ${problems.join("; ")}`), { status: 400 });
  const base = await listPortals();
  const filters = {
    title_filter: { ...(base.title_filter || {}) },
    location_filter: { ...(base.location_filter || {}) },
    salary_filter: { ...(base.salary_filter || {}) },
    max_posting_age_days: base.max_posting_age_days ?? null,
  };
  for (const [name, ops] of Object.entries(patch)) {
    if (name in PREF_LISTS) {
      const [group, key] = PREF_LISTS[name];
      filters[group][key] = applyList(strings(filters[group][key]), ops);
    }
  }
  if ("minSalaryUSD" in patch) {
    filters.salary_filter.min = patch.minSalaryUSD ?? 0;
    filters.salary_filter.currency = filters.salary_filter.currency || "USD";
  }
  if ("maxPostingAgeDays" in patch) filters.max_posting_age_days = patch.maxPostingAgeDays;
  return toFriendly(await updateFilters(filters));
}
