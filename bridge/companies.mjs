import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getDb, listInboxJobs, logActivity, setJobStatus } from "./db.mjs";
import { dataRoot, ensureDataLayout } from "./paths.mjs";

/** Open pipeline stages moved to skip when a company is blacklisted. */
const OPEN_STATUSES = new Set(["inbox", "evaluate", "ready"]);

function nowIso() {
  return new Date().toISOString();
}

export function slugifyCompany(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "company";
}

/* ------------------------------------------------------------------ */
/* Tracking defaults (global preference) + per-company schema          */
/* ------------------------------------------------------------------ */

export const BUILTIN_TRACKING = Object.freeze({
  lifetimeLimit: 3,
  periodLimit: null,
  periodDays: 30,
});

const TRACKING_KEY = "tracking_defaults";
const TRACKING_LIMITS = {
  lifetimeLimit: { min: 1, max: 100, label: "Lifetime cap" },
  periodLimit: { min: 1, max: 100, label: "Period cap" },
  periodDays: { min: 1, max: 365, label: "Period length" },
};

/** @type {WeakSet<object>} */
const migrated = new WeakSet();

/**
 * `use_defaults = 1` means the company follows the global tracking defaults;
 * `0` means it uses its own stored limits. Added lazily so older databases
 * upgrade in place; rows with non-default limits keep them as overrides.
 */
export function companiesDb() {
  const db = getDb();
  if (migrated.has(db)) return db;
  const cols = db.prepare(`PRAGMA table_info(companies)`).all();
  if (cols.length && !cols.some((c) => c.name === "use_defaults")) {
    db.exec(
      `ALTER TABLE companies ADD COLUMN use_defaults INTEGER NOT NULL DEFAULT 1`,
    );
    db.exec(`
      UPDATE companies SET use_defaults = 0
      WHERE NOT (
        lifetime_limit = ${BUILTIN_TRACKING.lifetimeLimit}
        AND period_limit IS NULL
        AND COALESCE(period_days, ${BUILTIN_TRACKING.periodDays}) = ${BUILTIN_TRACKING.periodDays}
      )
    `);
  }
  migrated.add(db);
  return db;
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

function wholeNumber(value, key) {
  const { min, max, label } = TRACKING_LIMITS[key];
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw badRequest(`${label} must be a whole number from ${min} to ${max}`);
  }
  return n;
}

/** Validates a partial tracking object; `periodLimit: null|""` means none. */
function validateTracking(input) {
  const out = {};
  if (input.lifetimeLimit !== undefined) {
    out.lifetimeLimit = wholeNumber(input.lifetimeLimit, "lifetimeLimit");
  }
  if (input.periodLimit !== undefined) {
    out.periodLimit =
      input.periodLimit === null || input.periodLimit === ""
        ? null
        : wholeNumber(input.periodLimit, "periodLimit");
  }
  if (input.periodDays !== undefined) {
    out.periodDays = wholeNumber(input.periodDays, "periodDays");
  }
  return out;
}

export function getTrackingDefaults() {
  const row = companiesDb()
    .prepare(`SELECT value_json FROM settings_kv WHERE key = ?`)
    .get(TRACKING_KEY);
  let stored = {};
  if (row?.value_json) {
    try {
      stored = JSON.parse(row.value_json) || {};
    } catch {
      stored = {};
    }
  }
  try {
    return { ...BUILTIN_TRACKING, ...validateTracking(stored) };
  } catch {
    return { ...BUILTIN_TRACKING };
  }
}

export function setTrackingDefaults(input = {}) {
  const next = { ...getTrackingDefaults(), ...validateTracking(input) };
  companiesDb()
    .prepare(
      `INSERT INTO settings_kv (key, value_json) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
    )
    .run(TRACKING_KEY, JSON.stringify(next));
  return next;
}

/* ------------------------------------------------------------------ */
/* Row mapping + job lookup                                            */
/* ------------------------------------------------------------------ */

function parseAliases(raw) {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function companyRow(row, defaults) {
  const useDefaults = row.use_defaults == null ? true : Boolean(row.use_defaults);
  const custom = {
    lifetimeLimit: row.lifetime_limit ?? defaults.lifetimeLimit,
    periodLimit: row.period_limit ?? null,
    periodDays: row.period_days ?? defaults.periodDays,
  };
  const effective = useDefaults ? defaults : custom;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    website: row.website || "",
    careersUrl: row.careers_url || "",
    notes: row.notes || "",
    aliases: parseAliases(row.aliases_json),
    tracked: Boolean(row.tracked),
    useDefaults,
    lifetimeLimit: effective.lifetimeLimit,
    periodLimit: effective.periodLimit,
    periodDays: effective.periodDays,
    /** The company's own limits, kept even while it follows the defaults. */
    customLimits: custom,
    blacklisted: Boolean(row.blacklisted),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function nameKeys(name, aliases = []) {
  return new Set([name, ...aliases].map(normalizeName).filter(Boolean));
}

function jobsMatching(allJobs, name, aliases) {
  const keys = nameKeys(name, aliases);
  return allJobs.filter((j) => keys.has(normalizeName(j.company)));
}

/** job id -> { score, verdict } for jobs that have an evaluation. */
function evaluationsByJob(db) {
  const rows = db
    .prepare(
      `SELECT j.id AS job_id, e.score, e.verdict
       FROM inbox_jobs j JOIN evaluations e ON e.id = j.evaluation_id`,
    )
    .all();
  return new Map(rows.map((r) => [r.job_id, r]));
}

function withScore(job, evals) {
  const ev = evals.get(job.id);
  if (!ev) return job;
  return {
    ...job,
    score: ev.score ?? undefined,
    verdict: ev.verdict || undefined,
  };
}

const APPLIED_STATES = ["applied", "interview", "rejected", "accepted"];

function appliedInWindow(jobs, days) {
  if (!days) return jobs.filter((j) => j.appliedAt || j.status === "applied");
  const cutoff = Date.now() - days * 86400000;
  return jobs.filter((j) => {
    if (!j.appliedAt && j.status !== "applied") return false;
    const t = Date.parse(j.appliedAt || j.statusChangedAt || "");
    return Number.isFinite(t) && t >= cutoff;
  });
}

function summarize(base, jobs, evals) {
  const applied = jobs.filter((j) => APPLIED_STATES.includes(j.status));
  const periodApplied = appliedInWindow(applied, base.periodDays);
  const lifetimeCount = applied.length;
  const atLifetimeLimit = lifetimeCount >= base.lifetimeLimit;
  const atPeriodLimit =
    base.periodLimit != null && periodApplied.length >= base.periodLimit;
  const openScores = jobs
    .filter((j) => j.status === "inbox")
    .map((j) => evals.get(j.id)?.score)
    .filter((s) => typeof s === "number");
  const appliedAts = applied.map((j) => j.appliedAt).filter(Boolean);
  const undatedApplied = applied.filter((j) => !j.appliedAt).length;
  return {
    ...base,
    counts: {
      inbox: jobs.filter((j) => j.status === "inbox").length,
      applied: jobs.filter((j) => j.status === "applied").length,
      interview: jobs.filter((j) => j.status === "interview").length,
      rejected: jobs.filter((j) => j.status === "rejected").length,
      accepted: jobs.filter((j) => j.status === "accepted").length,
      skip: jobs.filter((j) => j.status === "skip").length,
      lifetimeApplied: lifetimeCount,
      periodApplied: periodApplied.length,
    },
    atLimit: atLifetimeLimit || atPeriodLimit,
    bestScore: openScores.length ? Math.max(...openScores) : null,
    lastApplied:
      applied
        .map((j) => j.appliedAt || j.statusChangedAt)
        .filter(Boolean)
        .sort()
        .at(-1) || null,
    appliedAts,
    undatedApplied,
  };
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export function listCompanies({ q = "", trackedOnly = false } = {}) {
  const db = companiesDb();
  const defaults = getTrackingDefaults();
  let rows = db
    .prepare(`SELECT * FROM companies ORDER BY name COLLATE NOCASE ASC`)
    .all();
  if (trackedOnly) rows = rows.filter((r) => r.tracked);
  const query = q.trim().toLowerCase();
  if (query) {
    rows = rows.filter(
      (r) =>
        r.name.toLowerCase().includes(query) ||
        (r.slug || "").includes(query) ||
        parseAliases(r.aliases_json).some((a) =>
          a.toLowerCase().includes(query),
        ),
    );
  }

  const allJobs = listInboxJobs({ includeDone: true });
  const evals = evaluationsByJob(db);
  return rows.map((row) => {
    const base = companyRow(row, defaults);
    return summarize(base, jobsMatching(allJobs, base.name, base.aliases), evals);
  });
}

export function getCompany(slug) {
  const db = companiesDb();
  const row = db.prepare(`SELECT * FROM companies WHERE slug = ?`).get(slug);
  if (!row) throw new Error("Company not found");
  const defaults = getTrackingDefaults();
  const evals = evaluationsByJob(db);
  const jobs = jobsMatching(
    listInboxJobs({ includeDone: true }),
    row.name,
    parseAliases(row.aliases_json),
  );
  const found = summarize(companyRow(row, defaults), jobs, evals);

  const ids = jobs.map((j) => j.id).filter((id) => id != null);
  const events = ids.length
    ? db
        .prepare(
          `SELECT e.*, j.company, j.role, j.url
           FROM job_status_events e
           JOIN inbox_jobs j ON j.id = e.job_id
           WHERE e.job_id IN (${ids.map(() => "?").join(",")})
           ORDER BY e.created_at DESC, e.id DESC
           LIMIT 100`,
        )
        .all(...ids)
    : [];

  // Weekly activity (last 12 weeks)
  const weeks = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) {
    const start = new Date(now);
    start.setDate(start.getDate() - i * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const key = start.toISOString().slice(0, 10);
    const count = jobs.filter((j) => {
      const t = Date.parse(j.appliedAt || "");
      return Number.isFinite(t) && t >= start.getTime() && t < end.getTime();
    }).length;
    weeks.push({ weekStart: key, applied: count });
  }

  const silenceDays = (() => {
    const open = jobs.filter((j) =>
      ["applied", "interview"].includes(j.status),
    );
    if (!open.length) return null;
    const oldest = open
      .map((j) => Date.parse(j.appliedAt || j.statusChangedAt || ""))
      .filter(Number.isFinite)
      .sort((a, b) => a - b)[0];
    if (!oldest) return null;
    return Math.floor((Date.now() - oldest) / 86400000);
  })();

  return {
    ...found,
    defaults,
    jobs: jobs.map((j) => withScore(j, evals)),
    history: events.map((e) => ({
      id: e.id,
      from: e.from_status,
      to: e.to_status,
      note: e.note,
      at: e.created_at,
      role: e.role,
      url: e.url,
    })),
    activity: weeks,
    evidence: {
      silenceDays,
      openApplications: jobs.filter((j) =>
        ["applied", "interview"].includes(j.status),
      ).length,
      responsiveness:
        silenceDays == null
          ? "no-open-applications"
          : silenceDays > 28
            ? "silent-past-window"
            : "awaiting-response",
    },
  };
}

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

export function upsertCompany(input = {}) {
  const db = companiesDb();
  const name = String(input.name || "").trim();
  if (!name) throw badRequest("name is required");
  let slug = String(input.slug || slugifyCompany(name));
  const ts = nowIso();
  const existing = db.prepare(`SELECT * FROM companies WHERE slug = ?`).get(slug);
  const aliases = Array.isArray(input.aliases) ? input.aliases : [];
  const limits = validateTracking(input);
  const hasLimitInput = Object.keys(limits).length > 0;
  const defaults = getTrackingDefaults();

  // An explicit flag wins; otherwise sending limits implies an override.
  const useDefaults =
    input.useDefaults !== undefined
      ? Boolean(input.useDefaults)
      : hasLimitInput
        ? false
        : existing
          ? Boolean(existing.use_defaults)
          : true;

  if (existing) {
    db.prepare(
      `UPDATE companies SET
        name = ?, website = ?, careers_url = ?, notes = ?, aliases_json = ?,
        tracked = ?, lifetime_limit = ?, period_limit = ?, period_days = ?,
        use_defaults = ?, blacklisted = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      name,
      input.website ?? existing.website,
      input.careersUrl ?? existing.careers_url,
      input.notes ?? existing.notes,
      JSON.stringify(aliases.length ? aliases : parseAliases(existing.aliases_json)),
      input.tracked != null ? (input.tracked ? 1 : 0) : existing.tracked,
      limits.lifetimeLimit ?? existing.lifetime_limit,
      limits.periodLimit !== undefined ? limits.periodLimit : existing.period_limit,
      limits.periodDays ?? existing.period_days,
      useDefaults ? 1 : 0,
      input.blacklisted != null
        ? input.blacklisted
          ? 1
          : 0
        : existing.blacklisted,
      ts,
      existing.id,
    );
  } else {
    // Ensure unique slug
    let n = 1;
    while (db.prepare(`SELECT id FROM companies WHERE slug = ?`).get(slug)) {
      slug = `${slugifyCompany(name)}-${n++}`;
    }
    db.prepare(
      `INSERT INTO companies
        (name, slug, website, careers_url, notes, aliases_json, tracked,
         lifetime_limit, period_limit, period_days, use_defaults, blacklisted,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      name,
      slug,
      input.website || null,
      input.careersUrl || null,
      input.notes || null,
      JSON.stringify(aliases),
      input.tracked === false ? 0 : 1,
      limits.lifetimeLimit ?? defaults.lifetimeLimit,
      limits.periodLimit !== undefined ? limits.periodLimit : defaults.periodLimit,
      limits.periodDays ?? defaults.periodDays,
      useDefaults ? 1 : 0,
      input.blacklisted ? 1 : 0,
      ts,
      ts,
    );
  }
  return getCompany(slug);
}

export async function setCompanyBlacklist(slug, blacklisted = true) {
  const db = companiesDb();
  const row = db.prepare(`SELECT * FROM companies WHERE slug = ?`).get(slug);
  if (!row) throw new Error("Company not found");
  const aliases = parseAliases(row.aliases_json);
  db.prepare(
    `UPDATE companies SET blacklisted = ?, tracked = ?, updated_at = ? WHERE id = ?`,
  ).run(blacklisted ? 1 : 0, blacklisted ? 0 : row.tracked, nowIso(), row.id);

  let skipped = 0;
  if (blacklisted) {
    const openJobs = jobsMatching(
      listInboxJobs({ includeDone: true }),
      row.name,
      aliases,
    ).filter((j) => OPEN_STATUSES.has(j.status || "inbox"));
    const note = "Company blacklisted";
    for (const job of openJobs) {
      await setJobStatus(job.id, "skip", { note });
      skipped += 1;
    }
    logActivity({
      kind: "job_status",
      company: row.name,
      message:
        skipped > 0
          ? `Blacklisted ${row.name} — moved ${skipped} open job${skipped === 1 ? "" : "s"} to skip`
          : `Blacklisted ${row.name}`,
      details: { slug, blacklisted: true, skipped },
    });
  }

  const company = getCompany(slug);
  return skipped ? { ...company, skippedJobs: skipped } : company;
}

/**
 * Match a job company string against blacklisted companies (name + aliases).
 * @param {string} companyName
 * @returns {string | null} canonical company name if blacklisted
 */
export function isCompanyBlacklisted(companyName) {
  if (!companyName?.trim()) return null;
  const key = normalizeName(companyName);
  if (!key) return null;
  const db = companiesDb();
  const rows = db
    .prepare(`SELECT name, aliases_json FROM companies WHERE blacklisted = 1`)
    .all();
  for (const row of rows) {
    if (nameKeys(row.name, parseAliases(row.aliases_json)).has(key)) {
      return row.name;
    }
  }
  return null;
}

/**
 * Check lifetime + period caps before applying.
 * @returns {{ ok: boolean, reason?: string, company?: object }}
 */
export function checkApplyCaps(companyName, { force = false } = {}) {
  if (force) return { ok: true };
  const companies = listCompanies();
  const key = normalizeName(companyName);
  const company =
    companies.find(
      (c) =>
        normalizeName(c.name) === key ||
        c.aliases.some((a) => normalizeName(a) === key),
    ) || null;
  if (!company) return { ok: true };
  if (company.blacklisted) {
    return { ok: false, reason: "Company is blacklisted", company };
  }
  if (company.counts.lifetimeApplied >= company.lifetimeLimit) {
    return {
      ok: false,
      reason: `Lifetime application cap reached (${company.lifetimeLimit})`,
      company,
    };
  }
  if (
    company.periodLimit != null &&
    company.counts.periodApplied >= company.periodLimit
  ) {
    return {
      ok: false,
      reason: `Period cap reached (${company.periodLimit} / ${company.periodDays}d)`,
      company,
    };
  }
  return { ok: true, company };
}

/** Ensure a company row exists for a job's employer name. */
export function ensureCompanyForName(name) {
  if (!name?.trim()) return null;
  const slug = slugifyCompany(name);
  const db = companiesDb();
  const existing = db.prepare(`SELECT slug FROM companies WHERE slug = ?`).get(slug);
  if (existing) return existing.slug;
  const byName = db
    .prepare(`SELECT slug FROM companies WHERE lower(name) = lower(?)`)
    .get(name.trim());
  if (byName) return byName.slug;
  upsertCompany({ name: name.trim(), tracked: true });
  return slug;
}

export async function importCompassCompanies() {
  await ensureDataLayout();
  const candidates = [
    join(dataRoot(), ".career-compass", "companies.json"),
    join(dataRoot(), "..", "career-ops-data", ".career-compass", "companies.json"),
  ];
  let imported = 0;
  const defaults = getTrackingDefaults();
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const raw = JSON.parse(await readFile(file, "utf8"));
    const compassDefault = raw.defaultLimit ?? defaults.lifetimeLimit;
    for (const c of raw.companies || []) {
      const limit = c.limit ?? compassDefault;
      // Only carry over limits that differ from the default as overrides.
      const override =
        limit !== defaults.lifetimeLimit
          ? { lifetimeLimit: limit, useDefaults: false }
          : {};
      upsertCompany({
        name: c.name,
        website: c.website,
        careersUrl: c.url || c.careers_url,
        notes: c.notes,
        aliases: c.aliases || [],
        tracked: true,
        ...override,
      });
      imported += 1;
    }
    break;
  }
  return { ok: true, imported };
}
