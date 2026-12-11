/**
 * AI memory and chat history, scoped by `profile_id`.
 *
 * Only one profile exists today (`DEFAULT_PROFILE_ID`), but every read and
 * write takes a profile id so multi-profile support needs no migration.
 */

import { getDb } from "../db.mjs";

export const DEFAULT_PROFILE_ID = "default";
export const MEMORY_KINDS = ["fact", "link", "preference", "answer", "note"];
export const MEMORY_SOURCES = ["chat", "apply", "user"];

const MAX_KEY = 120;
const MAX_VALUE = 2000;
const MAX_MEMORIES = 300;
const MAX_MESSAGES = 200;

export class MemoryError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const nowIso = () => new Date().toISOString();

function profileOf(id) {
  const v = String(id || DEFAULT_PROFILE_ID).trim();
  return v || DEFAULT_PROFILE_ID;
}

function rowToMemory(r) {
  return {
    id: r.id,
    profileId: r.profile_id,
    kind: r.kind,
    key: r.key,
    value: r.value,
    source: r.source,
    jobId: r.job_id ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Validate and normalise a memory payload. */
export function cleanMemoryInput(input = {}) {
  const kind = MEMORY_KINDS.includes(String(input.kind)) ? String(input.kind) : "fact";
  const key = String(input.key ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_KEY);
  const value = String(input.value ?? "").trim().slice(0, MAX_VALUE);
  if (!key) throw new MemoryError("A memory needs a short title.");
  if (!value) throw new MemoryError("A memory needs some content.");
  const source = MEMORY_SOURCES.includes(String(input.source)) ? String(input.source) : "chat";
  const jobId = Number.isInteger(Number(input.jobId)) && Number(input.jobId) > 0 ? Number(input.jobId) : null;
  return { kind, key, value, source, jobId };
}

/**
 * @param {{ profileId?: string, q?: string, kind?: string, limit?: number }} [opts]
 */
export function listMemories({ profileId, q, kind, limit } = {}) {
  const clauses = ["profile_id = ?"];
  const args = [profileOf(profileId)];
  if (kind && MEMORY_KINDS.includes(kind)) {
    clauses.push("kind = ?");
    args.push(kind);
  }
  const needle = String(q || "").trim().toLowerCase();
  if (needle) {
    clauses.push("(LOWER(key) LIKE ? OR LOWER(value) LIKE ?)");
    const like = `%${needle.replace(/[%_]/g, "")}%`;
    args.push(like, like);
  }
  const cap = Math.max(1, Math.min(MAX_MEMORIES, Number(limit) || MAX_MEMORIES));
  const rows = getDb()
    .prepare(
      `SELECT * FROM ai_memory WHERE ${clauses.join(" AND ")} ORDER BY updated_at DESC, id DESC LIMIT ${cap}`,
    )
    .all(...args);
  return rows.map(rowToMemory);
}

export function getMemory(id, profileId) {
  const row = getDb()
    .prepare(`SELECT * FROM ai_memory WHERE id = ? AND profile_id = ?`)
    .get(Number(id), profileOf(profileId));
  return row ? rowToMemory(row) : null;
}

/** Insert, or update the existing memory with the same (kind, key). */
export function saveMemory(input, profileId) {
  const pid = profileOf(profileId);
  const m = cleanMemoryInput(input);
  const db = getDb();
  const existing = db
    .prepare(`SELECT id FROM ai_memory WHERE profile_id = ? AND kind = ? AND key = ?`)
    .get(pid, m.kind, m.key);
  const ts = nowIso();
  if (existing) {
    db.prepare(
      `UPDATE ai_memory SET value = ?, source = ?, job_id = ?, updated_at = ? WHERE id = ?`,
    ).run(m.value, m.source, m.jobId, ts, existing.id);
    return getMemory(existing.id, pid);
  }
  const count = db.prepare(`SELECT COUNT(*) AS n FROM ai_memory WHERE profile_id = ?`).get(pid).n;
  if (count >= MAX_MEMORIES) throw new MemoryError(`Memory is full (${MAX_MEMORIES} items). Delete some first.`);
  const info = db
    .prepare(
      `INSERT INTO ai_memory (profile_id, kind, key, value, source, job_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(pid, m.kind, m.key, m.value, m.source, m.jobId, ts, ts);
  return getMemory(Number(info.lastInsertRowid), pid);
}

/** Edit an existing memory by id. */
export function updateMemory(id, patch, profileId) {
  const pid = profileOf(profileId);
  const current = getMemory(id, pid);
  if (!current) throw new MemoryError("Memory not found.", 404);
  const m = cleanMemoryInput({
    kind: patch.kind ?? current.kind,
    key: patch.key ?? current.key,
    value: patch.value ?? current.value,
    source: current.source,
    jobId: current.jobId,
  });
  const clash = getDb()
    .prepare(`SELECT id FROM ai_memory WHERE profile_id = ? AND kind = ? AND key = ? AND id <> ?`)
    .get(pid, m.kind, m.key, current.id);
  if (clash) throw new MemoryError("Another memory already has that title.", 409);
  getDb()
    .prepare(`UPDATE ai_memory SET kind = ?, key = ?, value = ?, updated_at = ? WHERE id = ?`)
    .run(m.kind, m.key, m.value, nowIso(), current.id);
  return getMemory(current.id, pid);
}

export function deleteMemory(id, profileId) {
  const info = getDb()
    .prepare(`DELETE FROM ai_memory WHERE id = ? AND profile_id = ?`)
    .run(Number(id), profileOf(profileId));
  if (!info.changes) throw new MemoryError("Memory not found.", 404);
  return true;
}

export function clearMemories(profileId) {
  return Number(getDb().prepare(`DELETE FROM ai_memory WHERE profile_id = ?`).run(profileOf(profileId)).changes);
}

/** Most relevant memories for the prompt: newest first, trimmed to a budget. */
export function memoriesForPrompt(profileId, { maxItems = 40, maxChars = 4000 } = {}) {
  const out = [];
  let used = 0;
  for (const m of listMemories({ profileId, limit: maxItems })) {
    const cost = m.key.length + m.value.length + 16;
    if (used + cost > maxChars) break;
    used += cost;
    out.push(m);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Conversation (one rolling thread per profile)
// ---------------------------------------------------------------------------

/** @returns {Array<{ id: number, role: string, message: any, createdAt: string }>} */
export function listThread(profileId, limit = MAX_MESSAGES) {
  const rows = getDb()
    .prepare(
      `SELECT * FROM (SELECT * FROM ai_messages WHERE profile_id = ? ORDER BY id DESC LIMIT ?) ORDER BY id ASC`,
    )
    .all(profileOf(profileId), Math.max(1, Math.min(MAX_MESSAGES, limit)));
  return rows.map((r) => {
    let message = null;
    try {
      message = JSON.parse(r.content_json);
    } catch {
      /* skip corrupt */
    }
    return { id: r.id, role: r.role, message, createdAt: r.created_at };
  });
}

/** Replace the stored thread with the given messages (the client owns the history). */
export function saveThread(profileId, messages) {
  const pid = profileOf(profileId);
  const db = getDb();
  const list = (Array.isArray(messages) ? messages : []).slice(-MAX_MESSAGES);
  db.exec("BEGIN");
  try {
    db.prepare(`DELETE FROM ai_messages WHERE profile_id = ?`).run(pid);
    const stmt = db.prepare(
      `INSERT INTO ai_messages (profile_id, role, content_json, created_at) VALUES (?, ?, ?, ?)`,
    );
    for (const m of list) {
      stmt.run(pid, String(m?.role || "assistant"), JSON.stringify(m), nowIso());
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return list.length;
}

export function clearThread(profileId) {
  return Number(getDb().prepare(`DELETE FROM ai_messages WHERE profile_id = ?`).run(profileOf(profileId)).changes);
}

/** Everything the assistant stored, for resets and exports. */
export function clearAllAssistantData() {
  const db = getDb();
  db.exec("DELETE FROM ai_memory; DELETE FROM ai_messages;");
}
