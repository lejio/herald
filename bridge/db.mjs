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

const SCHEMA_VERSION = 1;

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
  `);

  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get("schema_version");
  if (!row) {
    db.prepare(
      "INSERT INTO meta (key, value) VALUES (?, ?)",
    ).run("schema_version", String(SCHEMA_VERSION));
  }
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

export function replacePortalsDoc(db, doc) {
  const tx = db.prepare("BEGIN IMMEDIATE");
  const commit = db.prepare("COMMIT");
  const rollback = db.prepare("ROLLBACK");
  tx.run();
  try {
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
      insertSetting.run(key, JSON.stringify(value));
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
  const mark = job.done ? "x" : " ";
  return `- [${mark}] ${parts.join(" | ")}`;
}

export async function exportPipelineMarkdown(db = getDb()) {
  const pending = db
    .prepare(
      `SELECT * FROM inbox_jobs WHERE done = 0 ORDER BY sort_order ASC, id ASC`,
    )
    .all();
  const processed = db
    .prepare(
      `SELECT * FROM inbox_jobs WHERE done = 1 ORDER BY sort_order ASC, id ASC`,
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
  await clearInboxInternal(db, { exportFile: true });
  metaSet(db, "inbox_cleared_at", nowIso());
  return { ok: true, cleared: true };
}

export function listInboxJobs({ includeDone = false } = {}) {
  const db = getDb();
  const rows = includeDone
    ? db
        .prepare(
          `SELECT * FROM inbox_jobs ORDER BY done ASC, sort_order ASC, id ASC`,
        )
        .all()
    : db
        .prepare(
          `SELECT * FROM inbox_jobs WHERE done = 0 ORDER BY sort_order ASC, id ASC`,
        )
        .all();

  return rows.map((row, index) => ({
    id: row.id,
    line: index + 1,
    done: Boolean(row.done),
    url: row.url,
    company: row.company || "",
    role: row.role || "",
    location: row.location || undefined,
    compensation: row.compensation || undefined,
    postedAt: row.posted_at || undefined,
    note: row.note || undefined,
  }));
}

export async function updateInboxJob({ url, action }) {
  if (!url || typeof url !== "string") throw new Error("url is required");
  const db = getDb();
  const row = db
    .prepare(`SELECT id, done FROM inbox_jobs WHERE url = ? AND done = 0 LIMIT 1`)
    .get(url);
  if (!row) {
    // Fall back to any matching URL (including done) for remove.
    const any = db.prepare(`SELECT id FROM inbox_jobs WHERE url = ? LIMIT 1`).get(url);
    if (!any) throw new Error("Inbox item not found");
    if (action === "remove") {
      db.prepare(`DELETE FROM inbox_jobs WHERE id = ?`).run(any.id);
      await exportPipelineMarkdown(db);
      return { ok: true };
    }
    throw new Error("Inbox item not found");
  }

  if (action === "remove") {
    db.prepare(`DELETE FROM inbox_jobs WHERE id = ?`).run(row.id);
  } else if (action === "done") {
    db.prepare(
      `UPDATE inbox_jobs SET done = 1, updated_at = ? WHERE id = ?`,
    ).run(nowIso(), row.id);
  } else {
    throw new Error(`Unknown action: ${action}`);
  }
  await exportPipelineMarkdown(db);
  return { ok: true };
}

/**
 * Merge jobs parsed from pipeline.md into the inbox table (upsert by URL).
 * Used after scans that still write markdown.
 */
export function upsertInboxJobs(jobs = []) {
  const db = getDb();
  const select = db.prepare(`SELECT id, done FROM inbox_jobs WHERE url = ?`);
  const insert = db.prepare(
    `INSERT INTO inbox_jobs
      (url, done, company, role, location, compensation, posted_at, note, labels_json, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const update = db.prepare(
    `UPDATE inbox_jobs SET
      done = ?, company = ?, role = ?, location = ?, compensation = ?,
      posted_at = ?, note = ?, labels_json = ?, sort_order = ?, updated_at = ?
     WHERE id = ?`,
  );

  const ts = nowIso();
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
        update.run(
          job.done ? 1 : existing.done,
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
        insert.run(
          job.url,
          job.done ? 1 : 0,
          job.company || "",
          job.role || "",
          job.location || null,
          job.compensation || null,
          job.postedAt || null,
          job.note || null,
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

export function listScanRuns({ limit = 20 } = {}) {
  const db = getDb();
  const n = Math.max(1, Math.min(100, Number(limit) || 20));
  const rows = db
    .prepare(
      `SELECT payload_json FROM scan_runs ORDER BY timestamp DESC, id DESC LIMIT ?`,
    )
    .all(n);
  return rows.map((r) => {
    try {
      return JSON.parse(r.payload_json);
    } catch {
      return { raw: r.payload_json };
    }
  });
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
