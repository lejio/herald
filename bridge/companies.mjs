import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getDb, listInboxJobs } from "./db.mjs";
import { dataRoot, ensureDataLayout } from "./paths.mjs";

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

function parseAliases(raw) {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
}

function companyRow(row) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    website: row.website || "",
    careersUrl: row.careers_url || "",
    notes: row.notes || "",
    aliases: parseAliases(row.aliases_json),
    tracked: Boolean(row.tracked),
    lifetimeLimit: row.lifetime_limit ?? 3,
    periodLimit: row.period_limit ?? null,
    periodDays: row.period_days ?? 30,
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

function jobsForCompany(name, aliases = []) {
  const keys = new Set(
    [name, ...aliases].map(normalizeName).filter(Boolean),
  );
  const all = listInboxJobs({ includeDone: true });
  return all.filter((j) => keys.has(normalizeName(j.company)));
}

function appliedInWindow(jobs, days) {
  if (!days) return jobs.filter((j) => j.appliedAt || j.status === "applied");
  const cutoff = Date.now() - days * 86400000;
  return jobs.filter((j) => {
    if (!j.appliedAt && j.status !== "applied") return false;
    const t = Date.parse(j.appliedAt || j.statusChangedAt || "");
    return Number.isFinite(t) && t >= cutoff;
  });
}

export function listCompanies({ q = "", trackedOnly = false } = {}) {
  const db = getDb();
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

  return rows.map((row) => {
    const base = companyRow(row);
    const jobs = jobsForCompany(base.name, base.aliases);
    const applied = jobs.filter((j) =>
      ["applied", "interview", "rejected", "accepted"].includes(j.status),
    );
    const periodApplied = appliedInWindow(applied, base.periodDays);
    const lifetimeCount = applied.length;
    const atLifetimeLimit = lifetimeCount >= base.lifetimeLimit;
    const atPeriodLimit =
      base.periodLimit != null && periodApplied.length >= base.periodLimit;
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
      lastApplied:
        applied
          .map((j) => j.appliedAt || j.statusChangedAt)
          .filter(Boolean)
          .sort()
          .at(-1) || null,
    };
  });
}

export function getCompany(slug) {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM companies WHERE slug = ?`).get(slug);
  if (!row) throw new Error("Company not found");
  const list = listCompanies();
  const found = list.find((c) => c.slug === slug);
  const jobs = jobsForCompany(found.name, found.aliases);
  const events = db
    .prepare(
      `SELECT e.*, j.company, j.role, j.url
       FROM job_status_events e
       JOIN inbox_jobs j ON j.id = e.job_id
       WHERE lower(j.company) = lower(?)
       ORDER BY e.created_at DESC
       LIMIT 100`,
    )
    .all(found.name);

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
    jobs,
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

export function upsertCompany(input = {}) {
  const db = getDb();
  const name = String(input.name || "").trim();
  if (!name) throw new Error("name is required");
  let slug = String(input.slug || slugifyCompany(name));
  const ts = nowIso();
  const existing = db.prepare(`SELECT * FROM companies WHERE slug = ?`).get(slug);
  const aliases = Array.isArray(input.aliases) ? input.aliases : [];

  if (existing) {
    db.prepare(
      `UPDATE companies SET
        name = ?, website = ?, careers_url = ?, notes = ?, aliases_json = ?,
        tracked = ?, lifetime_limit = ?, period_limit = ?, period_days = ?,
        blacklisted = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      name,
      input.website ?? existing.website,
      input.careersUrl ?? existing.careers_url,
      input.notes ?? existing.notes,
      JSON.stringify(aliases.length ? aliases : parseAliases(existing.aliases_json)),
      input.tracked != null ? (input.tracked ? 1 : 0) : existing.tracked,
      input.lifetimeLimit ?? existing.lifetime_limit,
      input.periodLimit !== undefined ? input.periodLimit : existing.period_limit,
      input.periodDays ?? existing.period_days,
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
         lifetime_limit, period_limit, period_days, blacklisted, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      name,
      slug,
      input.website || null,
      input.careersUrl || null,
      input.notes || null,
      JSON.stringify(aliases),
      input.tracked === false ? 0 : 1,
      input.lifetimeLimit ?? 3,
      input.periodLimit ?? null,
      input.periodDays ?? 30,
      input.blacklisted ? 1 : 0,
      ts,
      ts,
    );
  }
  return getCompany(slug);
}

export function setCompanyBlacklist(slug, blacklisted = true) {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM companies WHERE slug = ?`).get(slug);
  if (!row) throw new Error("Company not found");
  db.prepare(
    `UPDATE companies SET blacklisted = ?, tracked = ?, updated_at = ? WHERE id = ?`,
  ).run(blacklisted ? 1 : 0, blacklisted ? 0 : row.tracked, nowIso(), row.id);
  return getCompany(slug);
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
  const db = getDb();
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
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const raw = JSON.parse(await readFile(file, "utf8"));
    const defaultLimit = raw.defaultLimit ?? 3;
    for (const c of raw.companies || []) {
      upsertCompany({
        name: c.name,
        website: c.website,
        careersUrl: c.url || c.careers_url,
        notes: c.notes,
        aliases: c.aliases || [],
        lifetimeLimit: c.limit ?? defaultLimit,
        tracked: true,
      });
      imported += 1;
    }
    break;
  }
  return { ok: true, imported };
}
