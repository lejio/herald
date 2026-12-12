/**
 * Pre-evaluation gates: blacklist, dealbreakers, optional liveness.
 * Mirrors Career Ops gate order where Project X already has the data.
 */

import { getDb } from "./db.mjs";
import { checkApplyCaps } from "./companies.mjs";

function companyBlacklisted(companyName) {
  if (!companyName) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT name, blacklisted FROM companies
       WHERE lower(name) = lower(?) LIMIT 1`,
    )
    .get(String(companyName).trim());
  if (row?.blacklisted) return row.name;
  return null;
}

function dealbreakersFromPrefs() {
  try {
    const db = getDb();
    const row = db
      .prepare(`SELECT value_json FROM settings WHERE key = ?`)
      .get("scan_filters");
    if (!row?.value_json) return [];
    const prefs = JSON.parse(row.value_json);
    const titles = Array.isArray(prefs?.titlesMustExclude)
      ? prefs.titlesMustExclude
      : [];
    const locs = Array.isArray(prefs?.locationsBlock) ? prefs.locationsBlock : [];
    return { titlesMustExclude: titles, locationsBlock: locs };
  } catch {
    return { titlesMustExclude: [], locationsBlock: [] };
  }
}

function textHasAny(haystack, needles) {
  const h = String(haystack || "").toLowerCase();
  if (!h) return null;
  for (const n of needles || []) {
    const s = String(n || "").trim().toLowerCase();
    if (s && h.includes(s)) return n;
  }
  return null;
}

/**
 * Run cheap gates before spending tokens.
 * @param {{ job?: { id?: number, company?: string, role?: string, location?: string, url?: string }, jdText?: string, skipLiveness?: boolean }} input
 * @returns {{ ok: true } | { ok: false, code: string, message: string }}
 */
export function runEvalGates(input = {}) {
  const job = input.job || {};
  const jd = String(input.jdText || "");

  const blacklisted = companyBlacklisted(job.company);
  if (blacklisted) {
    return {
      ok: false,
      code: "BLACKLISTED",
      message: `Company "${blacklisted}" is blacklisted — evaluation skipped.`,
    };
  }

  // Caps check is informational for evaluate (force not required); still block
  // hard blacklist via checkApplyCaps when company row exists.
  if (job.company) {
    try {
      const caps = checkApplyCaps(job.company);
      if (!caps.ok && /blacklist/i.test(caps.reason || "")) {
        return {
          ok: false,
          code: "BLACKLISTED",
          message: caps.reason || "Company is blacklisted",
        };
      }
    } catch {
      /* company may not exist yet */
    }
  }

  const prefs = dealbreakersFromPrefs();
  const titleHit = textHasAny(job.role, prefs.titlesMustExclude);
  if (titleHit) {
    return {
      ok: false,
      code: "DEALBREAKER_TITLE",
      message: `Role matches excluded title "${titleHit}" — evaluation skipped.`,
    };
  }
  const locHit = textHasAny(
    [job.location, jd].filter(Boolean).join("\n"),
    prefs.locationsBlock,
  );
  if (locHit) {
    return {
      ok: false,
      code: "DEALBREAKER_LOCATION",
      message: `Posting matches blocked location "${locHit}" — evaluation skipped.`,
    };
  }

  return { ok: true };
}
