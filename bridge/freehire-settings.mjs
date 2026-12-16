import { getDb } from "./db.mjs";

export const FREEHIRE_SETTINGS_KEY = "freehire";
export const FREEHIRE_PROVIDER = "freehire";

const DEFAULT_CAPABILITIES = {
  jobSource: true,
  pullPipeline: true,
  pushPipeline: true,
  pullProfile: true,
  pushProfile: true,
  pullCv: true,
  pushCv: false,
};

const DEFAULT_SEARCH = {
  q: "",
  countries: "",
  work_mode: "",
  seniority: "",
  posted_within_days: 14,
  limit: 50,
};

function emptySettings() {
  return {
    apiKey: "",
    enabled: true,
    capabilities: { ...DEFAULT_CAPABILITIES },
    searchDefaults: { ...DEFAULT_SEARCH },
    lastSyncAt: null,
    lastSyncSummary: null,
  };
}

function normalizeCapabilities(input) {
  const src =
    input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const out = { ...DEFAULT_CAPABILITIES };
  for (const key of Object.keys(DEFAULT_CAPABILITIES)) {
    if (key in src) out[key] = Boolean(src[key]);
  }
  // Existing installs can have the obsolete whole-CV upload enabled.
  out.pushCv = false;
  return out;
}

function normalizeSearchDefaults(input) {
  const src =
    input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const days = Number(src.posted_within_days);
  const limit = Number(src.limit);
  return {
    q: src.q == null ? "" : String(src.q).trim().slice(0, 200),
    countries: src.countries == null ? "" : String(src.countries).trim().slice(0, 80),
    work_mode: src.work_mode == null ? "" : String(src.work_mode).trim().slice(0, 40),
    seniority: src.seniority == null ? "" : String(src.seniority).trim().slice(0, 40),
    posted_within_days: Number.isFinite(days)
      ? Math.min(90, Math.max(1, Math.floor(days)))
      : DEFAULT_SEARCH.posted_within_days,
    limit: Number.isFinite(limit)
      ? Math.min(100, Math.max(1, Math.floor(limit)))
      : DEFAULT_SEARCH.limit,
  };
}

/**
 * @param {unknown} value
 */
export function normalizeFreehireSettings(value) {
  const base = emptySettings();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const input = /** @type {Record<string, any>} */ (value);
  base.apiKey =
    input.apiKey == null ? "" : String(input.apiKey).trim().slice(0, 200);
  if ("enabled" in input) base.enabled = Boolean(input.enabled);
  base.capabilities = normalizeCapabilities(input.capabilities);
  base.searchDefaults = normalizeSearchDefaults(input.searchDefaults);
  base.lastSyncAt =
    typeof input.lastSyncAt === "string" && input.lastSyncAt
      ? input.lastSyncAt
      : null;
  base.lastSyncSummary =
    input.lastSyncSummary && typeof input.lastSyncSummary === "object"
      ? input.lastSyncSummary
      : null;
  return base;
}

function readRaw() {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_json FROM settings WHERE key = ?`)
    .get(FREEHIRE_SETTINGS_KEY);
  if (!row?.value_json) return emptySettings();
  try {
    return normalizeFreehireSettings(JSON.parse(row.value_json));
  } catch {
    return emptySettings();
  }
}

function writeRaw(settings) {
  const db = getDb();
  db.prepare(
    `INSERT INTO settings (key, value_json) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
  ).run(FREEHIRE_SETTINGS_KEY, JSON.stringify(settings));
}

/** Full settings including plaintext apiKey (bridge-internal). */
export function getFreehireSettings() {
  return readRaw();
}

/** Public view: never returns plaintext key. */
export function getFreehireSettingsPublic() {
  const s = readRaw();
  return {
    enabled: s.enabled,
    hasKey: Boolean(s.apiKey),
    apiKey: s.apiKey ? "••••••••" : "",
    capabilities: s.capabilities,
    searchDefaults: s.searchDefaults,
    lastSyncAt: s.lastSyncAt,
    lastSyncSummary: s.lastSyncSummary,
  };
}

/**
 * Partial update. Pass `apiKey: ""` to clear; omit apiKey to keep existing.
 * @param {Record<string, unknown>} input
 */
export function setFreehireSettings(input = {}) {
  const current = readRaw();
  const next = normalizeFreehireSettings({
    ...current,
    ...input,
    capabilities:
      input.capabilities !== undefined
        ? { ...current.capabilities, .../** @type {object} */ (input.capabilities) }
        : current.capabilities,
    searchDefaults:
      input.searchDefaults !== undefined
        ? {
            ...current.searchDefaults,
            .../** @type {object} */ (input.searchDefaults),
          }
        : current.searchDefaults,
    apiKey:
      input.apiKey !== undefined
        ? String(input.apiKey ?? "").trim()
        : current.apiKey,
  });
  writeRaw(next);
  return getFreehireSettingsPublic();
}

export function setFreehireLastSync(summary) {
  const current = readRaw();
  current.lastSyncAt = new Date().toISOString();
  current.lastSyncSummary = summary && typeof summary === "object" ? summary : null;
  writeRaw(current);
  return getFreehireSettingsPublic();
}

export function getFreehireApiKey() {
  return readRaw().apiKey || "";
}
