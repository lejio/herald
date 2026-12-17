import { DatabaseSync } from "node:sqlite";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile, rename, copyFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { load, dump } from "js-yaml";
import {
  dataRoot,
  dbPath,
  portalsPath,
  pipelinePath,
  scanRunsPath,
  scanHistoryPath,
  portalHealthPath,
} from "./paths.mjs";

const SCHEMA_VERSION = 5;

export const JOB_STATUSES = [
  "inbox",
  "evaluate",
  "ready",
  "applied",
  "interview",
  "rejected",
  "accepted",
  "skip",
];

/** @type {DatabaseSync | null} */
let dbInstance = null;

const LIST_KINDS = [
  "tracked_companies",
  "job_boards",
  "search_queries",
  "interamt_searches",
  "seek_searches",
  "topdev_searches",
  "dayforce_boards",
];

const SETTING_KEYS = [
  "title_filter",
  "location_filter",
  "salary_filter",
  "content_filter",
  "visa_filter",
  "max_posting_age_days",
  "scan_history",
  "preferred_languages",
  "employment_type_filter",
  "workplace_filter",
  "staffing_agency_filter",
  "country_eligibility_filter",
  "experience_filter",
  "title_filter_full",
];

export function getDb() {
  if (!dbInstance) throw new Error("Database not initialized; call openDatabase() first");
  return dbInstance;
}

/** Close the singleton DB so tests can reopen against a fresh temp path. */
export function resetDatabaseForTests() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      /* already closed */
    }
    dbInstance = null;
  }
}

export async function openDatabase() {
  if (dbInstance) return dbInstance;

  const path = dbPath();
  await mkdir(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrateSchema(db);
  dbInstance = db;
  await migrateFromFilesIfNeeded(db);
  return db;
}

function migrateSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS portals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      position INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      entry_json TEXT NOT NULL,
      UNIQUE(kind, position)
    );
    CREATE INDEX IF NOT EXISTS idx_portals_kind ON portals(kind);

    CREATE TABLE IF NOT EXISTS inbox_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL UNIQUE,
      done INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'inbox',
      status_changed_at TEXT,
      applied_at TEXT,
      evaluation_id INTEGER,
      company TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT '',
      location TEXT,
      compensation TEXT,
      posted_at TEXT,
      note TEXT,
      labels_json TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_inbox_done ON inbox_jobs(done, sort_order);

    CREATE TABLE IF NOT EXISTS scan_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      status TEXT,
      payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scan_runs_ts ON scan_runs(timestamp);

    CREATE TABLE IF NOT EXISTS scan_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      url TEXT NOT NULL UNIQUE,
      first_seen TEXT,
      portal TEXT,
      title TEXT,
      company TEXT,
      status TEXT,
      payload_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scan_history_company ON scan_history(company);

    CREATE TABLE IF NOT EXISTS portal_health (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp TEXT NOT NULL,
      company TEXT NOT NULL,
      status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_memory (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id TEXT NOT NULL DEFAULT 'default',
      kind TEXT NOT NULL DEFAULT 'fact',
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'chat',
      job_id INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(profile_id, kind, key)
    );
    CREATE INDEX IF NOT EXISTS idx_ai_memory_profile ON ai_memory(profile_id, updated_at);

    CREATE TABLE IF NOT EXISTS ai_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id TEXT NOT NULL DEFAULT 'default',
      role TEXT NOT NULL,
      content_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_messages_profile ON ai_messages(profile_id, id);
  `);

  migrateToV2(db);
  migrateToV3(db);
  migrateToV4(db);
  migrateToV5(db);

  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get("schema_version");
  if (!row) {
    db.prepare(
      "INSERT INTO meta (key, value) VALUES (?, ?)",
    ).run("schema_version", String(SCHEMA_VERSION));
  } else if (Number(row.value) < SCHEMA_VERSION) {
    metaSet(db, "schema_version", String(SCHEMA_VERSION));
  }
}

function tableHasColumn(db, table, column) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  return cols.some((c) => c.name === column);
}

function migrateToV2(db) {
  if (!tableHasColumn(db, "inbox_jobs", "status")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN status TEXT NOT NULL DEFAULT 'inbox'`);
  }
  if (!tableHasColumn(db, "inbox_jobs", "status_changed_at")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN status_changed_at TEXT`);
  }
  if (!tableHasColumn(db, "inbox_jobs", "applied_at")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN applied_at TEXT`);
  }
  if (!tableHasColumn(db, "inbox_jobs", "evaluation_id")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN evaluation_id INTEGER`);
  }

  // Backfill status from legacy done flag once.
  db.exec(`
    UPDATE inbox_jobs SET status = 'skip', done = 1
    WHERE done = 1 AND (status IS NULL OR status = '' OR status = 'inbox');
  `);
  db.exec(`
    UPDATE inbox_jobs SET status = 'inbox', done = 0
    WHERE done = 0 AND (status IS NULL OR status = '');
  `);
  db.exec(`
    UPDATE inbox_jobs SET status_changed_at = COALESCE(status_changed_at, updated_at, created_at)
    WHERE status_changed_at IS NULL;
  `);

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_inbox_status ON inbox_jobs(status, sort_order);
    CREATE INDEX IF NOT EXISTS idx_inbox_company_status ON inbox_jobs(company, status);

    CREATE TABLE IF NOT EXISTS job_status_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(job_id) REFERENCES inbox_jobs(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_job_events_job ON job_status_events(job_id, created_at);

    CREATE TABLE IF NOT EXISTS scan_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      cadence_hours INTEGER NOT NULL DEFAULT 24,
      interval_unit TEXT NOT NULL DEFAULT 'hours',
      interval_every INTEGER NOT NULL DEFAULT 24,
      preferred_time TEXT,
      weekdays_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
      timezone TEXT,
      scan_type TEXT NOT NULL DEFAULT 'portals',
      options_json TEXT NOT NULL DEFAULT '{}',
      last_run_at TEXT,
      next_run_at TEXT,
      last_status TEXT,
      last_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      website TEXT,
      careers_url TEXT,
      notes TEXT,
      aliases_json TEXT,
      tracked INTEGER NOT NULL DEFAULT 1,
      lifetime_limit INTEGER NOT NULL DEFAULT 3,
      period_limit INTEGER,
      period_days INTEGER DEFAULT 30,
      blacklisted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_companies_name ON companies(name);

    CREATE TABLE IF NOT EXISTS evaluations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      job_id INTEGER,
      url TEXT,
      company TEXT,
      role TEXT,
      score REAL,
      verdict TEXT,
      report_md TEXT,
      provider TEXT,
      model TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY(job_id) REFERENCES inbox_jobs(id) ON DELETE SET NULL
    );
    CREATE INDEX IF NOT EXISTS idx_evaluations_job ON evaluations(job_id);

    CREATE TABLE IF NOT EXISTS settings_kv (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    -- Append-only; intentionally no foreign keys so entries outlive their jobs.
    CREATE TABLE IF NOT EXISTS activity_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      kind TEXT NOT NULL,
      job_id INTEGER,
      url TEXT,
      company TEXT,
      title TEXT,
      message TEXT NOT NULL DEFAULT '',
      details_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_activity_ts ON activity_log(id DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_kind ON activity_log(kind, id DESC);

    -- Cached job description + parsed sections/facts (fetched lazily).
    CREATE TABLE IF NOT EXISTS job_details (
      job_id INTEGER PRIMARY KEY,
      state TEXT NOT NULL,
      jd_text TEXT,
      sections_json TEXT,
      facts_json TEXT,
      source TEXT,
      evidence TEXT,
      fetched_at TEXT NOT NULL,
      FOREIGN KEY(job_id) REFERENCES inbox_jobs(id) ON DELETE CASCADE
    );
  `);
}

/**
 * @param {number} jobId
 * @returns {{
 *   jobId: number, state: string, jdText: string | null,
 *   sections: unknown[], facts: Record<string, unknown>,
 *   source: string | null, evidence: string | null, fetchedAt: string,
 * } | null}
 */
export function getJobDetailRow(jobId, db = getDb()) {
  const row = db
    .prepare(`SELECT * FROM job_details WHERE job_id = ?`)
    .get(Number(jobId));
  if (!row) return null;
  const parse = (s, fallback) => {
    try {
      return s ? JSON.parse(s) : fallback;
    } catch {
      return fallback;
    }
  };
  return {
    jobId: row.job_id,
    state: row.state,
    jdText: row.jd_text ?? null,
    sections: parse(row.sections_json, []),
    facts: parse(row.facts_json, {}),
    source: row.source ?? null,
    evidence: row.evidence ?? null,
    fetchedAt: row.fetched_at,
  };
}

export function upsertJobDetailRow(
  jobId,
  { state, jdText = null, sections = [], facts = {}, source = null, evidence = null },
  db = getDb(),
) {
  db.prepare(
    `INSERT INTO job_details
       (job_id, state, jd_text, sections_json, facts_json, source, evidence, fetched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(job_id) DO UPDATE SET
       state = excluded.state,
       jd_text = excluded.jd_text,
       sections_json = excluded.sections_json,
       facts_json = excluded.facts_json,
       source = excluded.source,
       evidence = excluded.evidence,
       fetched_at = excluded.fetched_at`,
  ).run(
    Number(jobId),
    state,
    jdText,
    JSON.stringify(sections),
    JSON.stringify(facts),
    source,
    evidence,
    nowIso(),
  );
}

export const ACTIVITY_KINDS = [
  "verify_run",
  "job_expired",
  "job_status",
  "job_removed",
  "scan_completed",
  "triage_run",
  "auto_filter_run",
  "evaluate_run",
  "bulk_status",
];

/**
 * Append an entry to the activity log. Never throws (logging must not break
 * the action being logged).
 * @param {{
 *   kind: string,
 *   message: string,
 *   jobId?: number | null,
 *   url?: string | null,
 *   company?: string | null,
 *   title?: string | null,
 *   details?: unknown,
 * }} entry
 */
export function logActivity(entry, db) {
  try {
    const conn = db || getDb();
    conn
      .prepare(
        `INSERT INTO activity_log (ts, kind, job_id, url, company, title, message, details_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        nowIso(),
        entry.kind,
        entry.jobId ?? null,
        entry.url ?? null,
        entry.company ?? null,
        entry.title ?? null,
        entry.message || "",
        entry.details === undefined ? null : JSON.stringify(entry.details),
      );
  } catch {
    /* best effort */
  }
}

/**
 * @param {{ kind?: string, q?: string, before?: number, limit?: number }} [opts]
 * @returns {{ entries: Array<object>, nextBefore: number | null }}
 */
export function listActivity({ kind, q, before, limit = 50 } = {}) {
  const db = getDb();
  const max = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const where = [];
  const params = [];
  if (kind) {
    const kinds = String(kind).split(",").filter(Boolean);
    where.push(`kind IN (${kinds.map(() => "?").join(",")})`);
    params.push(...kinds);
  }
  if (q && q.trim()) {
    const like = `%${q.trim().toLowerCase()}%`;
    where.push(
      `(LOWER(COALESCE(company,'')) LIKE ? OR LOWER(COALESCE(title,'')) LIKE ?
        OR LOWER(COALESCE(url,'')) LIKE ? OR LOWER(message) LIKE ?)`,
    );
    params.push(like, like, like, like);
  }
  if (before) {
    where.push("id < ?");
    params.push(Number(before));
  }
  const rows = db
    .prepare(
      `SELECT * FROM activity_log
       ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY id DESC LIMIT ?`,
    )
    .all(...params, max + 1);
  const hasMore = rows.length > max;
  const page = hasMore ? rows.slice(0, max) : rows;
  return {
    entries: page.map((r) => ({
      id: r.id,
      ts: r.ts,
      kind: r.kind,
      jobId: r.job_id ?? undefined,
      url: r.url || undefined,
      company: r.company || undefined,
      title: r.title || undefined,
      message: r.message,
      details: r.details_json ? safeJson(r.details_json) : undefined,
    })),
    nextBefore: hasMore ? page[page.length - 1].id : null,
  };
}

function migrateToV3(db) {
  const table = db
    .prepare(
      `SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'scan_schedules'`,
    )
    .get();
  if (!table) return;

  if (!tableHasColumn(db, "scan_schedules", "interval_unit")) {
    db.exec(
      `ALTER TABLE scan_schedules ADD COLUMN interval_unit TEXT NOT NULL DEFAULT 'hours'`,
    );
  }
  if (!tableHasColumn(db, "scan_schedules", "interval_every")) {
    db.exec(
      `ALTER TABLE scan_schedules ADD COLUMN interval_every INTEGER NOT NULL DEFAULT 24`,
    );
  }
  if (!tableHasColumn(db, "scan_schedules", "preferred_time")) {
    db.exec(`ALTER TABLE scan_schedules ADD COLUMN preferred_time TEXT`);
  }
  if (!tableHasColumn(db, "scan_schedules", "weekdays_json")) {
    db.exec(
      `ALTER TABLE scan_schedules ADD COLUMN weekdays_json TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]'`,
    );
  }
  if (!tableHasColumn(db, "scan_schedules", "timezone")) {
    db.exec(`ALTER TABLE scan_schedules ADD COLUMN timezone TEXT`);
  }

  if (metaGet(db, "schedules_v3_backfill") !== "1") {
    db.exec(`
      UPDATE scan_schedules
      SET interval_unit = COALESCE(NULLIF(interval_unit, ''), 'hours'),
          interval_every = CASE
            WHEN cadence_hours IS NOT NULL AND cadence_hours > 0 THEN cadence_hours
            WHEN interval_every IS NOT NULL AND interval_every > 0 THEN interval_every
            ELSE 24
          END
    `);
    metaSet(db, "schedules_v3_backfill", "1");
  }
}

function migrateToV4(db) {
  if (!tableHasColumn(db, "inbox_jobs", "tailored_cv_id")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN tailored_cv_id TEXT`);
  }
  if (!tableHasColumn(db, "inbox_jobs", "cover_md")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN cover_md TEXT`);
  }
  if (!tableHasColumn(db, "evaluations", "action")) {
    db.exec(`ALTER TABLE evaluations ADD COLUMN action TEXT`);
  }
  if (!tableHasColumn(db, "evaluations", "summary_json")) {
    db.exec(`ALTER TABLE evaluations ADD COLUMN summary_json TEXT`);
  }
  if (!tableHasColumn(db, "evaluations", "band_json")) {
    db.exec(`ALTER TABLE evaluations ADD COLUMN band_json TEXT`);
  }
}

function migrateToV5(db) {
  if (!tableHasColumn(db, "inbox_jobs", "external_ids_json")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN external_ids_json TEXT`);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS sync_links (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      local_id TEXT NOT NULL,
      remote_id TEXT NOT NULL,
      last_local_hash TEXT,
      last_remote_hash TEXT,
      last_synced_at TEXT,
      UNIQUE(provider, entity_type, local_id)
    );
    CREATE INDEX IF NOT EXISTS idx_sync_links_remote
      ON sync_links(provider, entity_type, remote_id);

    CREATE TABLE IF NOT EXISTS sync_conflicts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      local_id TEXT,
      remote_id TEXT,
      field TEXT NOT NULL DEFAULT '',
      local_value_json TEXT,
      remote_value_json TEXT,
      local_updated_at TEXT,
      remote_updated_at TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      resolution TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sync_conflicts_open
      ON sync_conflicts(provider, status, created_at);
  `);
}

function metaGet(db, key) {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
  return row?.value ?? null;
}

function metaSet(db, key, value) {
  db.prepare(
    "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  ).run(key, String(value));
}

async function migrateFromFilesIfNeeded(db) {
  if (metaGet(db, "migrated_from_files") === "1") return;

  const portalsFile = portalsPath();
  if (existsSync(portalsFile)) {
    try {
      const text = await readFile(portalsFile, "utf8");
      const doc = load(text) || {};
      if (doc && typeof doc === "object" && !Array.isArray(doc)) {
        replacePortalsDoc(db, doc);
      }
    } catch (err) {
      console.warn("[db] portals.yml migration skipped:", err?.message || err);
    }
  }

  // User asked to clear inbox — do not import pipeline.md jobs.
  await clearInboxInternal(db, { exportFile: true });

  await importScanRunsFromFile(db).catch((err) => {
    console.warn("[db] scan-runs migration skipped:", err?.message || err);
  });
  await importScanHistoryFromFile(db).catch((err) => {
    console.warn("[db] scan-history migration skipped:", err?.message || err);
  });
  await importPortalHealthFromFile(db).catch((err) => {
    console.warn("[db] portal-health migration skipped:", err?.message || err);
  });

  // Keep scanner-facing portals.yml in sync with the DB.
  await exportPortalsYaml(db).catch(() => {});

  metaSet(db, "migrated_from_files", "1");
  metaSet(db, "inbox_cleared_at", new Date().toISOString());
}

function nowIso() {
  return new Date().toISOString();
}

/** App-owned settings that must survive portal YAML replace/import. */
const PROTECTED_SETTING_KEYS = ["user_profile"];

export function replacePortalsDoc(db, doc) {
  const tx = db.prepare("BEGIN IMMEDIATE");
  const commit = db.prepare("COMMIT");
  const rollback = db.prepare("ROLLBACK");
  tx.run();
  try {
    /** @type {Map<string, string>} */
    const preserved = new Map();
    for (const key of PROTECTED_SETTING_KEYS) {
      const row = db
        .prepare("SELECT value_json FROM settings WHERE key = ?")
        .get(key);
      if (row) preserved.set(key, row.value_json);
    }

    db.prepare("DELETE FROM portals").run();
    db.prepare("DELETE FROM settings").run();

    const insertPortal = db.prepare(
      `INSERT INTO portals (kind, position, name, enabled, entry_json)
       VALUES (?, ?, ?, ?, ?)`,
    );
    const insertSetting = db.prepare(
      `INSERT INTO settings (key, value_json) VALUES (?, ?)`,
    );

    for (const kind of LIST_KINDS) {
      const list = Array.isArray(doc[kind]) ? doc[kind] : [];
      list.forEach((entry, position) => {
        const row =
          entry && typeof entry === "object" && !Array.isArray(entry)
            ? entry
            : { value: entry };
        const name = String(row.name ?? "").trim();
        const enabled = row.enabled === false ? 0 : 1;
        insertPortal.run(kind, position, name, enabled, JSON.stringify(row));
      });
    }

    for (const key of SETTING_KEYS) {
      if (key in doc) {
        insertSetting.run(key, JSON.stringify(doc[key]));
      }
    }

    // Preserve any unknown top-level keys as settings.
    for (const [key, value] of Object.entries(doc)) {
      if (LIST_KINDS.includes(key) || SETTING_KEYS.includes(key)) continue;
      if (PROTECTED_SETTING_KEYS.includes(key)) continue;
      insertSetting.run(key, JSON.stringify(value));
    }

    for (const [key, valueJson] of preserved) {
      insertSetting.run(key, valueJson);
    }

    commit.run();
  } catch (err) {
    rollback.run();
    throw err;
  }
}

export function loadPortalsDocFromDb(db = getDb()) {
  const doc = {};
  for (const kind of LIST_KINDS) {
    const rows = db
      .prepare(
        `SELECT entry_json FROM portals WHERE kind = ? ORDER BY position ASC`,
      )
      .all(kind);
    doc[kind] = rows.map((r) => JSON.parse(r.entry_json));
  }
  if (!Array.isArray(doc.tracked_companies)) doc.tracked_companies = [];
  if (!Array.isArray(doc.job_boards)) doc.job_boards = [];

  const settings = db.prepare(`SELECT key, value_json FROM settings`).all();
  for (const row of settings) {
    if (PROTECTED_SETTING_KEYS.includes(row.key)) continue;
    try {
      doc[row.key] = JSON.parse(row.value_json);
    } catch {
      doc[row.key] = row.value_json;
    }
  }
  return doc;
}

export async function exportPortalsYaml(db = getDb()) {
  const doc = loadPortalsDocFromDb(db);
  const text = dump(doc, {
    lineWidth: 120,
    noRefs: true,
    sortingKeys: false,
  });
  const file = portalsPath();
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${Date.now()}.tmp`;
  await writeFile(tmp, text, "utf8");
  await rename(tmp, file);
  return file;
}

export async function backupPortalsYaml() {
  const dest = portalsPath();
  if (!existsSync(dest)) return null;
  const backup = `${dest}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  await copyFile(dest, backup);
  return backup;
}

function formatInboxLine(job) {
  const parts = [job.url, job.company || "", job.role || ""];
  if (job.location) parts.push(job.location);
  else if (job.compensation || job.posted_at || job.note) parts.push("");
  if (job.compensation) parts.push(job.compensation);
  else if (job.posted_at || job.note) parts.push("");
  if (job.posted_at) parts.push(`posted: ${job.posted_at}`);
  if (job.note) parts.push(`note: ${job.note}`);
  if (job.labels_json) {
    try {
      const labels = JSON.parse(job.labels_json);
      for (const [k, v] of Object.entries(labels || {})) {
        if (k === "posted" || k === "note") continue;
        parts.push(`${k}: ${v}`);
      }
    } catch {
      /* ignore */
    }
  }
  const mark =
    job.status && job.status !== "inbox" ? "x" : job.done ? "x" : " ";
  return `- [${mark}] ${parts.join(" | ")}`;
}

export async function exportPipelineMarkdown(db = getDb()) {
  const pending = db
    .prepare(
      `SELECT * FROM inbox_jobs WHERE status = 'inbox' ORDER BY sort_order ASC, id ASC`,
    )
    .all();
  const processed = db
    .prepare(
      `SELECT * FROM inbox_jobs WHERE status != 'inbox' ORDER BY sort_order ASC, id ASC`,
    )
    .all();

  const lines = [
    "# Pipeline",
    "",
    "## Pending",
    ...pending.map(formatInboxLine),
    "",
    "## Processed",
    ...processed.map(formatInboxLine),
    "",
  ];
  const file = pipelinePath();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, lines.join("\n"), "utf8");
  return file;
}

async function clearInboxInternal(db, { exportFile = true } = {}) {
  db.prepare("DELETE FROM inbox_jobs").run();
  if (exportFile) await exportPipelineMarkdown(db);
}

export async function clearInbox() {
  const db = getDb();
  const count = db.prepare("SELECT COUNT(*) AS n FROM inbox_jobs").get().n;
  if (count > 0) {
    logActivity(
      {
        kind: "job_removed",
        message: `Cleared inbox (${count} job${count === 1 ? "" : "s"} removed)`,
        details: { cleared: count },
      },
      db,
    );
  }
  await clearInboxInternal(db, { exportFile: true });
  metaSet(db, "inbox_cleared_at", nowIso());
  return { ok: true, cleared: true };
}

function mapJobRow(row, index = 0) {
  const status = row.status || (row.done ? "skip" : "inbox");
  const score =
    typeof row.eval_score === "number"
      ? row.eval_score
      : typeof row.score === "number"
        ? row.score
        : undefined;
  const verdict = row.eval_verdict || row.verdict || undefined;
  const labels = row.labels_json ? safeJson(row.labels_json) : undefined;
  const externalIds = row.external_ids_json
    ? safeJson(row.external_ids_json)
    : undefined;
  return {
    id: row.id,
    line: index + 1,
    done: status !== "inbox" && status !== "evaluate" && status !== "ready",
    status,
    url: row.url,
    company: row.company || "",
    role: row.role || "",
    location: row.location || undefined,
    compensation: row.compensation || undefined,
    postedAt: row.posted_at || undefined,
    note: row.note || undefined,
    appliedAt: row.applied_at || undefined,
    statusChangedAt: row.status_changed_at || undefined,
    labels,
    externalIds:
      externalIds && typeof externalIds === "object" ? externalIds : undefined,
    evaluationId: row.evaluation_id || undefined,
    tailoredCvId: row.tailored_cv_id || undefined,
    hasCover: Boolean(row.cover_md),
    score: score ?? undefined,
    verdict: verdict || undefined,
  };
}

/** SELECT inbox_jobs with latest evaluation score/verdict attached. */
const JOB_SELECT_WITH_EVAL = `SELECT j.*, e.score AS eval_score, e.verdict AS eval_verdict
  FROM inbox_jobs j
  LEFT JOIN evaluations e ON e.id = j.evaluation_id`;

function getJobRowWithEval(db, jobId) {
  return db
    .prepare(`${JOB_SELECT_WITH_EVAL} WHERE j.id = ?`)
    .get(jobId);
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function listInboxJobs({ includeDone = false, status } = {}) {
  const db = getDb();
  let rows;
  if (status) {
    // Inbox tab folds leftover Evaluate-stage jobs (score shown on the row).
    if (status === "inbox") {
      rows = db
        .prepare(
          `${JOB_SELECT_WITH_EVAL} WHERE j.status IN ('inbox', 'evaluate') ORDER BY j.sort_order ASC, j.id ASC`,
        )
        .all();
    } else {
      rows = db
        .prepare(
          `${JOB_SELECT_WITH_EVAL} WHERE j.status = ? ORDER BY j.sort_order ASC, j.id ASC`,
        )
        .all(status);
    }
  } else if (includeDone) {
    rows = db
      .prepare(
        `${JOB_SELECT_WITH_EVAL} ORDER BY
          CASE j.status WHEN 'inbox' THEN 0 ELSE 1 END ASC,
          j.sort_order ASC, j.id ASC`,
      )
      .all();
  } else {
    rows = db
      .prepare(
        `${JOB_SELECT_WITH_EVAL} WHERE j.status = 'inbox' ORDER BY j.sort_order ASC, j.id ASC`,
      )
      .all();
  }

  return rows.map((row, index) => mapJobRow(row, index));
}

export function jobStatusCounts() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT status, COUNT(*) AS n FROM inbox_jobs GROUP BY status`,
    )
    .all();
  const counts = Object.fromEntries(JOB_STATUSES.map((s) => [s, 0]));
  for (const row of rows) {
    if (row.status in counts) counts[row.status] = row.n;
  }
  return counts;
}

export async function updateInboxJob({ url, action }) {
  if (!url || typeof url !== "string") throw new Error("url is required");
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, done, status FROM inbox_jobs WHERE url = ? AND status = 'inbox' LIMIT 1`,
    )
    .get(url);
  if (!row) {
    // Fall back to any matching URL (including done) for remove.
    const any = db
      .prepare(`SELECT id, company, role, status FROM inbox_jobs WHERE url = ? LIMIT 1`)
      .get(url);
    if (!any) throw new Error("Inbox item not found");
    if (action === "remove") {
      db.prepare(`DELETE FROM inbox_jobs WHERE id = ?`).run(any.id);
      logRemoved(db, { ...any, url });
      await exportPipelineMarkdown(db);
      return { ok: true };
    }
    throw new Error("Inbox item not found");
  }

  if (action === "remove") {
    const full = db
      .prepare(`SELECT id, company, role, status FROM inbox_jobs WHERE id = ?`)
      .get(row.id);
    db.prepare(`DELETE FROM inbox_jobs WHERE id = ?`).run(row.id);
    logRemoved(db, { ...full, url });
  } else if (action === "done") {
    await setJobStatusInternal(db, row.id, "skip", { note: "marked done" });
  } else {
    throw new Error(`Unknown action: ${action}`);
  }
  await exportPipelineMarkdown(db);
  return { ok: true };
}

function logRemoved(db, job) {
  logActivity(
    {
      kind: "job_removed",
      message: `Removed from ${job.status && job.status !== "inbox" ? job.status : "inbox"}`,
      url: job.url,
      company: job.company,
      title: job.role,
    },
    db,
  );
}

/**
 * @param {number} jobId
 * @param {string} toStatus
 * @param {{ note?: string, force?: boolean, companySlug?: string, silent?: boolean }} [opts]
 */
export async function setJobStatus(jobId, toStatus, opts = {}) {
  if (!JOB_STATUSES.includes(toStatus)) {
    throw new Error(`Invalid status: ${toStatus}`);
  }
  const db = getDb();
  const row = db.prepare(`SELECT * FROM inbox_jobs WHERE id = ?`).get(jobId);
  if (!row) throw new Error("Job not found");
  await setJobStatusInternal(db, jobId, toStatus, opts);
  await exportPipelineMarkdown(db);
  return mapJobRow(getJobRowWithEval(db, jobId));
}

async function setJobStatusInternal(db, jobId, toStatus, opts = {}) {
  const row = db.prepare(`SELECT * FROM inbox_jobs WHERE id = ?`).get(jobId);
  if (!row) throw new Error("Job not found");
  const from = row.status || (row.done ? "skip" : "inbox");
  if (from === toStatus) return;

  const ts = nowIso();
  const done =
    toStatus === "inbox" || toStatus === "evaluate" || toStatus === "ready"
      ? 0
      : 1;
  const appliedAt =
    toStatus === "applied"
      ? ts
      : toStatus === "inbox"
        ? null
        : row.applied_at;

  db.prepare(
    `UPDATE inbox_jobs SET
      status = ?, done = ?, status_changed_at = ?, applied_at = ?,
      note = COALESCE(?, note), updated_at = ?
     WHERE id = ?`,
  ).run(
    toStatus,
    done,
    ts,
    appliedAt,
    opts.note ?? null,
    ts,
    jobId,
  );

  db.prepare(
    `INSERT INTO job_status_events (job_id, from_status, to_status, note, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(jobId, from, toStatus, opts.note || null, ts);

  if (!opts.silent) {
    logActivity(
      {
        kind: "job_status",
        message: `${from} → ${toStatus}${opts.note ? ` (${opts.note})` : ""}`,
        jobId,
        url: row.url,
        company: row.company,
        title: row.role,
        details: { from, to: toStatus },
      },
      db,
    );
  }
}

/** Normalize company names for blacklist matching (mirrors companies.mjs). */
function normalizeCompanyName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/**
 * Build normalized name/alias → canonical name for blacklisted companies.
 * Kept in db.mjs (not imported from companies.mjs) to avoid a circular import.
 * @returns {Map<string, string>}
 */
function loadBlacklistedCompanyKeys(db = getDb()) {
  /** @type {Map<string, string>} */
  const keys = new Map();
  let rows = [];
  try {
    rows = db
      .prepare(
        `SELECT name, aliases_json FROM companies WHERE blacklisted = 1`,
      )
      .all();
  } catch {
    return keys;
  }
  for (const row of rows) {
    const aliases = [];
    if (row.aliases_json) {
      try {
        const parsed = JSON.parse(row.aliases_json);
        if (Array.isArray(parsed)) aliases.push(...parsed.map(String));
      } catch {
        /* ignore bad JSON */
      }
    }
    for (const label of [row.name, ...aliases]) {
      const key = normalizeCompanyName(label);
      if (key) keys.set(key, row.name);
    }
  }
  return keys;
}

function resolveNewJobStatus(job, blacklistedKeys) {
  const blacklistedAs = blacklistedKeys.get(
    normalizeCompanyName(job.company),
  );
  if (blacklistedAs) {
    return {
      status: "skip",
      done: 1,
      note: job.note || "Company blacklisted",
    };
  }
  const status = job.status || (job.done ? "skip" : "inbox");
  const open =
    status === "inbox" || status === "evaluate" || status === "ready";
  return { status, done: open ? 0 : 1, note: job.note || null };
}

/**
 * Merge jobs parsed from pipeline.md into the inbox table (upsert by URL).
 * Used after scans that still write markdown.
 */
export function upsertInboxJobs(jobs = []) {
  const db = getDb();
  const select = db.prepare(
    `SELECT id, done, status FROM inbox_jobs WHERE url = ?`,
  );
  const insert = db.prepare(
    `INSERT INTO inbox_jobs
      (url, done, status, status_changed_at, company, role, location, compensation, posted_at, note, labels_json, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const updateMeta = db.prepare(
    `UPDATE inbox_jobs SET
      company = ?, role = ?, location = ?, compensation = ?,
      posted_at = ?, note = COALESCE(?, note), labels_json = COALESCE(?, labels_json),
      sort_order = ?, updated_at = ?
     WHERE id = ?`,
  );

  const ts = nowIso();
  const blacklistedKeys = loadBlacklistedCompanyKeys(db);
  const tx = db.prepare("BEGIN IMMEDIATE");
  const commit = db.prepare("COMMIT");
  const rollback = db.prepare("ROLLBACK");
  tx.run();
  try {
    jobs.forEach((job, index) => {
      if (!job?.url) return;
      const existing = select.get(job.url);
      const labels = job.labels ? JSON.stringify(job.labels) : null;
      if (existing) {
        // Never downgrade a later pipeline status when scanner re-imports.
        updateMeta.run(
          job.company || "",
          job.role || "",
          job.location || null,
          job.compensation || null,
          job.postedAt || null,
          job.note || null,
          labels,
          index,
          ts,
          existing.id,
        );
      } else {
        const resolved = resolveNewJobStatus(job, blacklistedKeys);
        insert.run(
          job.url,
          resolved.done,
          resolved.status,
          ts,
          job.company || "",
          job.role || "",
          job.location || null,
          job.compensation || null,
          job.postedAt || null,
          resolved.note,
          labels,
          index,
          ts,
          ts,
        );
      }
    });
    commit.run();
  } catch (err) {
    rollback.run();
    throw err;
  }
}

/**
 * Upsert a single scanner offer into inbox. Returns whether a new inbox row
 * was created (existing URLs only refresh metadata).
 * @param {{
 *   url: string,
 *   company?: string,
 *   role?: string,
 *   location?: string,
 *   postedAt?: string,
 *   note?: string,
 *   labels?: Record<string, string>,
 *   externalIds?: Record<string, string>,
 * }} job
 */
export function ingestOfferToInbox(job) {
  if (!job?.url) return null;
  const db = getDb();
  const existing = db
    .prepare(`SELECT id, done, status, labels_json, external_ids_json FROM inbox_jobs WHERE url = ?`)
    .get(job.url);
  const labels = mergeJsonObjects(existing?.labels_json, job.labels);
  const externalIds = mergeJsonObjects(
    existing?.external_ids_json,
    job.externalIds,
  );
  const labelsJson = labels ? JSON.stringify(labels) : null;
  const externalIdsJson = externalIds ? JSON.stringify(externalIds) : null;
  const ts = nowIso();

  if (existing) {
    db.prepare(
      `UPDATE inbox_jobs SET
        company = COALESCE(NULLIF(?, ''), company),
        role = COALESCE(NULLIF(?, ''), role),
        location = COALESCE(?, location),
        compensation = COALESCE(?, compensation),
        posted_at = COALESCE(?, posted_at),
        note = COALESCE(?, note),
        labels_json = COALESCE(?, labels_json),
        external_ids_json = COALESCE(?, external_ids_json),
        updated_at = ?
       WHERE id = ?`,
    ).run(
      job.company || "",
      job.role || "",
      job.location || null,
      job.compensation || null,
      job.postedAt || null,
      job.note || null,
      labelsJson,
      externalIdsJson,
      ts,
      existing.id,
    );
    return {
      created: false,
      job: mapJobRow(getJobRowWithEval(db, existing.id)),
      counts: jobStatusCounts(),
    };
  }

  const maxOrder =
    db.prepare(`SELECT COALESCE(MAX(sort_order), -1) AS n FROM inbox_jobs`).get()
      ?.n ?? -1;
  const resolved = resolveNewJobStatus(job, loadBlacklistedCompanyKeys(db));
  const info = db
    .prepare(
      `INSERT INTO inbox_jobs
        (url, done, status, status_changed_at, company, role, location, compensation, posted_at, note, labels_json, external_ids_json, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      job.url,
      resolved.done,
      resolved.status,
      ts,
      job.company || "",
      job.role || "",
      job.location || null,
      job.compensation || null,
      job.postedAt || null,
      resolved.note,
      labelsJson,
      externalIdsJson,
      maxOrder + 1,
      ts,
      ts,
    );
  return {
    created: true,
    job: mapJobRow(getJobRowWithEval(db, info.lastInsertRowid)),
    counts: jobStatusCounts(),
  };
}

function mergeJsonObjects(existingJson, incoming) {
  if (!incoming || typeof incoming !== "object") {
    return existingJson ? safeJson(existingJson) : null;
  }
  const base =
    existingJson && typeof existingJson === "string"
      ? safeJson(existingJson) || {}
      : {};
  return { ...base, ...incoming };
}

/**
 * @param {number} jobId
 */
export function getInboxJobById(jobId) {
  const db = getDb();
  const row = getJobRowWithEval(db, jobId);
  return row ? mapJobRow(row) : null;
}

/**
 * @param {string} url
 */
export function findInboxJobByUrl(url) {
  if (!url) return null;
  const db = getDb();
  const row = db
    .prepare(`${JOB_SELECT_WITH_EVAL} WHERE j.url = ? LIMIT 1`)
    .get(url);
  return row ? mapJobRow(row) : null;
}

/**
 * Find a job by freehire public slug (external_ids or labels).
 * @param {string} slug
 */
export function findInboxJobByFreehireSlug(slug) {
  if (!slug) return null;
  const db = getDb();
  const rows = db
    .prepare(
      `${JOB_SELECT_WITH_EVAL}
       WHERE j.external_ids_json LIKE ?
          OR j.labels_json LIKE ?
       ORDER BY j.id ASC`,
    )
    .all(`%"freehireSlug":"${slug}"%`, `%"freehireSlug":"${slug}"%`);
  for (const row of rows) {
    const mapped = mapJobRow(row);
    const fromExt = mapped.externalIds?.freehireSlug;
    const fromLabel = mapped.labels?.freehireSlug;
    if (fromExt === slug || fromLabel === slug) return mapped;
  }
  return null;
}

/**
 * @param {number} jobId
 * @param {Record<string, string>} ids
 */
export function mergeJobExternalIds(jobId, ids) {
  const db = getDb();
  const row = db
    .prepare(`SELECT external_ids_json, labels_json FROM inbox_jobs WHERE id = ?`)
    .get(jobId);
  if (!row) throw new Error("Job not found");
  const externalIds = mergeJsonObjects(row.external_ids_json, ids) || {};
  const labels = mergeJsonObjects(row.labels_json, {
    source: ids.source || "freehire",
    freehireSlug: ids.freehireSlug,
  });
  db.prepare(
    `UPDATE inbox_jobs SET external_ids_json = ?, labels_json = ?, updated_at = ? WHERE id = ?`,
  ).run(JSON.stringify(externalIds), JSON.stringify(labels), nowIso(), jobId);
  return getInboxJobById(jobId);
}

/**
 * @param {number} jobId
 * @param {string | null | undefined} note
 */
export async function setJobNote(jobId, note) {
  const db = getDb();
  const row = db.prepare(`SELECT id FROM inbox_jobs WHERE id = ?`).get(jobId);
  if (!row) throw new Error("Job not found");
  db.prepare(`UPDATE inbox_jobs SET note = ?, updated_at = ? WHERE id = ?`).run(
    note == null ? null : String(note),
    nowIso(),
    jobId,
  );
  await exportPipelineMarkdown(db);
  return getInboxJobById(jobId);
}

/**
 * @param {{
 *   provider: string,
 *   entityType: string,
 *   localId: string,
 *   remoteId: string,
 *   localHash?: string | null,
 *   remoteHash?: string | null,
 * }} link
 */
export function upsertSyncLink(link) {
  const db = getDb();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO sync_links
      (provider, entity_type, local_id, remote_id, last_local_hash, last_remote_hash, last_synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider, entity_type, local_id) DO UPDATE SET
       remote_id = excluded.remote_id,
       last_local_hash = excluded.last_local_hash,
       last_remote_hash = excluded.last_remote_hash,
       last_synced_at = excluded.last_synced_at`,
  ).run(
    link.provider,
    link.entityType,
    String(link.localId),
    String(link.remoteId),
    link.localHash ?? null,
    link.remoteHash ?? null,
    ts,
  );
  return db
    .prepare(
      `SELECT * FROM sync_links WHERE provider = ? AND entity_type = ? AND local_id = ?`,
    )
    .get(link.provider, link.entityType, String(link.localId));
}

/**
 * @param {string} provider
 * @param {string} entityType
 * @param {string} localId
 */
export function getSyncLink(provider, entityType, localId) {
  return (
    getDb()
      .prepare(
        `SELECT * FROM sync_links WHERE provider = ? AND entity_type = ? AND local_id = ?`,
      )
      .get(provider, entityType, String(localId)) || null
  );
}

/**
 * @param {string} provider
 * @param {string} entityType
 * @param {string} remoteId
 */
export function getSyncLinkByRemote(provider, entityType, remoteId) {
  return (
    getDb()
      .prepare(
        `SELECT * FROM sync_links WHERE provider = ? AND entity_type = ? AND remote_id = ? LIMIT 1`,
      )
      .get(provider, entityType, String(remoteId)) || null
  );
}

/**
 * @param {{
 *   provider: string,
 *   entityType: string,
 *   localId?: string | null,
 *   remoteId?: string | null,
 *   field?: string,
 *   localValue?: unknown,
 *   remoteValue?: unknown,
 *   localUpdatedAt?: string | null,
 *   remoteUpdatedAt?: string | null,
 * }} conflict
 */
export function insertSyncConflict(conflict) {
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO sync_conflicts
        (id, provider, entity_type, local_id, remote_id, field, local_value_json, remote_value_json,
         local_updated_at, remote_updated_at, status, created_at)
       VALUES (
         (SELECT id FROM sync_conflicts WHERE provider = :provider AND entity_type = :type
            AND local_id IS :localId AND remote_id IS :remoteId AND field = :field AND status = 'open'
            ORDER BY id DESC LIMIT 1),
         :provider, :type, :localId, :remoteId, :field, :localValue, :remoteValue,
         :localAt, :remoteAt, 'open', :now)
       ON CONFLICT(id) DO UPDATE SET local_value_json = excluded.local_value_json,
         remote_value_json = excluded.remote_value_json, local_updated_at = excluded.local_updated_at,
         remote_updated_at = excluded.remote_updated_at
       RETURNING id`,
    )
    .get({
      provider: conflict.provider,
      type: conflict.entityType,
      localId: conflict.localId != null ? String(conflict.localId) : null,
      remoteId: conflict.remoteId != null ? String(conflict.remoteId) : null,
      field: conflict.field || "",
      localValue: JSON.stringify(conflict.localValue ?? null),
      remoteValue: JSON.stringify(conflict.remoteValue ?? null),
      localAt: conflict.localUpdatedAt || null,
      remoteAt: conflict.remoteUpdatedAt || null,
      now: nowIso(),
    });
  return getSyncConflict(info.id);
}

/**
 * @param {number|string} id
 */
export function getSyncConflict(id) {
  const row = getDb()
    .prepare(`SELECT * FROM sync_conflicts WHERE id = ?`)
    .get(id);
  return row ? mapConflictRow(row) : null;
}

/**
 * @param {{ provider?: string, status?: string }} [opts]
 */
export function listSyncConflicts(opts = {}) {
  const provider = opts.provider || "freehire";
  const status = opts.status || "open";
  const rows = getDb()
    .prepare(
      `SELECT * FROM sync_conflicts
       WHERE provider = ? AND status = ?
       ORDER BY created_at DESC, id DESC`,
    )
    .all(provider, status);
  return rows.map(mapConflictRow);
}

/**
 * @param {number|string} id
 * @param {string} resolution
 */
export function resolveSyncConflictRow(id, resolution) {
  const db = getDb();
  db.prepare(
    `UPDATE sync_conflicts SET status = 'resolved', resolution = ?, resolved_at = ? WHERE id = ?`,
  ).run(resolution, nowIso(), id);
  return getSyncConflict(id);
}

function mapConflictRow(row) {
  return {
    id: row.id,
    provider: row.provider,
    entityType: row.entity_type,
    localId: row.local_id,
    remoteId: row.remote_id,
    field: row.field || "",
    localValue: safeJson(row.local_value_json),
    remoteValue: safeJson(row.remote_value_json),
    localUpdatedAt: row.local_updated_at || null,
    remoteUpdatedAt: row.remote_updated_at || null,
    status: row.status,
    resolution: row.resolution || null,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at || null,
  };
}

function parseTsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith("#"));
  if (!lines.length) return { header: null, rows: [] };
  let header = null;
  let rows = lines;
  if (lines[0].includes("\t")) {
    header = lines[0].split("\t");
    rows = lines.slice(1);
  }
  return {
    header,
    rows: rows.map((line) => {
      const cols = line.split("\t");
      if (!header) return { raw: line, cols };
      const obj = { raw: line };
      header.forEach((h, i) => {
        obj[h] = cols[i] ?? "";
      });
      return obj;
    }),
  };
}

async function importScanRunsFromFile(db) {
  const file = scanRunsPath();
  if (!existsSync(file)) return;
  const text = await readFile(file, "utf8");
  const { rows } = parseTsv(text);
  const count = db.prepare(`SELECT COUNT(*) AS n FROM scan_runs`).get().n;
  if (count > 0) return;
  const insert = db.prepare(
    `INSERT INTO scan_runs (timestamp, status, payload_json) VALUES (?, ?, ?)`,
  );
  const tx = db.prepare("BEGIN IMMEDIATE");
  const commit = db.prepare("COMMIT");
  const rollback = db.prepare("ROLLBACK");
  tx.run();
  try {
    for (const row of rows) {
      insert.run(
        row.timestamp || row.ts || "",
        row.status || null,
        JSON.stringify(row),
      );
    }
    commit.run();
  } catch (err) {
    rollback.run();
    throw err;
  }
}

async function importScanHistoryFromFile(db) {
  const file = scanHistoryPath();
  if (!existsSync(file)) return;
  const text = await readFile(file, "utf8");
  const { rows } = parseTsv(text);
  const count = db.prepare(`SELECT COUNT(*) AS n FROM scan_history`).get().n;
  if (count > 0) return;
  const insert = db.prepare(
    `INSERT OR IGNORE INTO scan_history
      (url, first_seen, portal, title, company, status, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const tx = db.prepare("BEGIN IMMEDIATE");
  const commit = db.prepare("COMMIT");
  const rollback = db.prepare("ROLLBACK");
  tx.run();
  try {
    for (const row of rows) {
      if (!row.url) continue;
      insert.run(
        row.url,
        row.first_seen || null,
        row.portal || null,
        row.title || null,
        row.company || null,
        row.status || null,
        JSON.stringify(row),
      );
    }
    commit.run();
  } catch (err) {
    rollback.run();
    throw err;
  }
}

async function importPortalHealthFromFile(db) {
  const file = portalHealthPath();
  if (!existsSync(file)) return;
  const text = await readFile(file, "utf8");
  const { rows } = parseTsv(text);
  const count = db.prepare(`SELECT COUNT(*) AS n FROM portal_health`).get().n;
  if (count > 0) return;
  const insert = db.prepare(
    `INSERT INTO portal_health (timestamp, company, status) VALUES (?, ?, ?)`,
  );
  for (const row of rows) {
    insert.run(row.timestamp || "", row.company || "", row.status || "");
  }
}

/**
 * Re-read scanner-written files into SQLite after a scan.
 */
export async function syncFromScannerFiles() {
  const db = getDb();

  // Inbox: import new/updated jobs from pipeline.md
  const { parseInbox } = await import("./inbox.mjs");
  const md = await readFile(pipelinePath(), "utf8").catch(() => "");
  const jobs = parseInbox(md);
  upsertInboxJobs(jobs);

  // Scan runs: append any new timestamps
  if (existsSync(scanRunsPath())) {
    const text = await readFile(scanRunsPath(), "utf8");
    const { rows } = parseTsv(text);
    const existing = new Set(
      db
        .prepare(`SELECT timestamp FROM scan_runs`)
        .all()
        .map((r) => r.timestamp),
    );
    const insert = db.prepare(
      `INSERT INTO scan_runs (timestamp, status, payload_json) VALUES (?, ?, ?)`,
    );
    for (const row of rows) {
      const ts = row.timestamp || row.ts || "";
      if (!ts || existing.has(ts)) continue;
      insert.run(ts, row.status || null, JSON.stringify(row));
    }
  }

  // Scan history: upsert by URL
  if (existsSync(scanHistoryPath())) {
    const text = await readFile(scanHistoryPath(), "utf8");
    const { rows } = parseTsv(text);
    const upsert = db.prepare(
      `INSERT INTO scan_history
        (url, first_seen, portal, title, company, status, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(url) DO UPDATE SET
         first_seen = excluded.first_seen,
         portal = excluded.portal,
         title = excluded.title,
         company = excluded.company,
         status = excluded.status,
         payload_json = excluded.payload_json`,
    );
    const tx = db.prepare("BEGIN IMMEDIATE");
    const commit = db.prepare("COMMIT");
    const rollback = db.prepare("ROLLBACK");
    tx.run();
    try {
      for (const row of rows) {
        if (!row.url) continue;
        upsert.run(
          row.url,
          row.first_seen || null,
          row.portal || null,
          row.title || null,
          row.company || null,
          row.status || null,
          JSON.stringify(row),
        );
      }
      commit.run();
    } catch (err) {
      rollback.run();
      throw err;
    }
  }

  // Portal health: append new rows
  if (existsSync(portalHealthPath())) {
    const text = await readFile(portalHealthPath(), "utf8");
    const { rows } = parseTsv(text);
    const existing = new Set(
      db
        .prepare(`SELECT timestamp || '\t' || company FROM portal_health`)
        .all()
        .map((r) => Object.values(r)[0]),
    );
    const insert = db.prepare(
      `INSERT INTO portal_health (timestamp, company, status) VALUES (?, ?, ?)`,
    );
    for (const row of rows) {
      const key = `${row.timestamp || ""}\t${row.company || ""}`;
      if (existing.has(key)) continue;
      insert.run(row.timestamp || "", row.company || "", row.status || "");
    }
  }

  return { ok: true };
}

function mapScanRunRow(row) {
  let payload = {};
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    payload = { raw: row.payload_json };
  }
  return {
    ...payload,
    id: row.id,
    timestamp: payload.timestamp || row.timestamp,
    status: payload.status || row.status,
  };
}

export function listScanRuns({ limit = 20 } = {}) {
  const db = getDb();
  const n = Math.max(1, Math.min(100, Number(limit) || 20));
  const rows = db
    .prepare(
      `SELECT id, timestamp, status, payload_json FROM scan_runs ORDER BY timestamp DESC, id DESC LIMIT ?`,
    )
    .all(n);
  return rows.map(mapScanRunRow);
}

export function getScanRun(id) {
  const db = getDb();
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return null;
  const row = db
    .prepare(
      `SELECT id, timestamp, status, payload_json FROM scan_runs WHERE id = ?`,
    )
    .get(n);
  if (!row) return null;
  return mapScanRunRow(row);
}

/**
 * Insert a Herald-owned scan history row (Reverse ATS and other scanners
 * that do not write data/scan-runs.tsv).
 * @param {Record<string, unknown>} payload
 * @returns {{ id: number, timestamp: string, status: string }}
 */
export function insertScanRun(payload) {
  const db = getDb();
  const timestamp =
    typeof payload.timestamp === "string" && payload.timestamp
      ? payload.timestamp
      : new Date().toISOString();
  const status =
    typeof payload.status === "string" && payload.status
      ? payload.status
      : "completed";
  const body = { ...payload, timestamp, status };
  const info = db
    .prepare(
      `INSERT INTO scan_runs (timestamp, status, payload_json) VALUES (?, ?, ?)`,
    )
    .run(timestamp, status, JSON.stringify(body));
  return { id: Number(info.lastInsertRowid), timestamp, status };
}

/**
 * Merge fields into an existing scan_runs payload (e.g. attach live logs to a
 * scanner-written TSV row after sync).
 * @param {number|string} id
 * @param {Record<string, unknown>} patch
 */
export function updateScanRunPayload(id, patch) {
  const db = getDb();
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return null;
  const row = db
    .prepare(
      `SELECT id, timestamp, status, payload_json FROM scan_runs WHERE id = ?`,
    )
    .get(n);
  if (!row) return null;
  let payload = {};
  try {
    payload = JSON.parse(row.payload_json);
  } catch {
    payload = { raw: row.payload_json };
  }
  const next = { ...payload, ...patch };
  const status =
    typeof next.status === "string" && next.status
      ? next.status
      : row.status;
  const timestamp =
    typeof next.timestamp === "string" && next.timestamp
      ? next.timestamp
      : row.timestamp;
  db.prepare(
    `UPDATE scan_runs SET timestamp = ?, status = ?, payload_json = ? WHERE id = ?`,
  ).run(timestamp, status, JSON.stringify(next), n);
  return mapScanRunRow({
    id: n,
    timestamp,
    status,
    payload_json: JSON.stringify(next),
  });
}

/** True when a scan_runs row already exists for this session timestamp. */
export function scanRunExistsForTimestamp(timestamp) {
  if (!timestamp) return false;
  const db = getDb();
  const row = db
    .prepare(`SELECT id FROM scan_runs WHERE timestamp = ? LIMIT 1`)
    .get(String(timestamp));
  return Boolean(row);
}

export function dbInfo() {
  return {
    path: dbPath(),
    dataRoot: dataRoot(),
    schemaVersion: Number(metaGet(getDb(), "schema_version") || SCHEMA_VERSION),
    migrated: metaGet(getDb(), "migrated_from_files") === "1",
    inboxClearedAt: metaGet(getDb(), "inbox_cleared_at"),
  };
}
