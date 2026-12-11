import { getDb } from "./db.mjs";

export const USER_PROFILE_KEY = "user_profile";
export const ONBOARDING_META_KEY = "onboarding_completed";

export const PROFILE_FIELDS = [
  "profileName",
  "firstName",
  "middleName",
  "lastName",
  "email",
  "phone",
  "website",
  "linkedin",
  "location",
  "headline",
  "github",
  "bio",
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\/.+/i;
/** Unique local Profile name: letters, numbers, . _ - ; no spaces. */
const PROFILE_NAME_RE = /^[a-zA-Z0-9._-]+$/;

export function emptyProfile() {
  /** @type {Record<string, string>} */
  const profile = {};
  for (const key of PROFILE_FIELDS) profile[key] = "";
  return profile;
}

/**
 * @param {unknown} value
 * @returns {Record<string, string>}
 */
export function normalizeProfile(value) {
  const base = emptyProfile();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const input = /** @type {Record<string, unknown>} */ (value);
  for (const key of PROFILE_FIELDS) {
    if (key in input && input[key] != null) {
      base[key] = String(input[key]).trim();
    }
  }
  // Migrate legacy nickname → profileName
  if (!base.profileName && input.nickname != null && String(input.nickname).trim()) {
    base.profileName = String(input.nickname).trim();
  }
  // Migrate legacy single `name` into first/last when present.
  if (
    !base.firstName &&
    !base.middleName &&
    !base.lastName &&
    input.name != null &&
    String(input.name).trim()
  ) {
    const parts = String(input.name).trim().split(/\s+/);
    base.firstName = parts[0] || "";
    if (parts.length === 2) {
      base.lastName = parts[1];
    } else if (parts.length > 2) {
      base.middleName = parts.slice(1, -1).join(" ");
      base.lastName = parts[parts.length - 1];
    }
  }
  return base;
}

/**
 * @param {Record<string, string>} profile
 */
export function validateProfile(profile) {
  if (profile.profileName) {
    if (/\s/.test(profile.profileName)) {
      throw new Error("Profile name cannot contain spaces");
    }
    if (!PROFILE_NAME_RE.test(profile.profileName)) {
      throw new Error(
        "Profile name may only use letters, numbers, periods, underscores, and hyphens",
      );
    }
  }
  if (profile.email && !EMAIL_RE.test(profile.email)) {
    throw new Error("Email looks invalid");
  }
  for (const key of ["website", "linkedin", "github"]) {
    const value = profile[key];
    if (value && !URL_RE.test(value)) {
      throw new Error(
        `${key[0].toUpperCase()}${key.slice(1)} must start with http:// or https://`,
      );
    }
  }
}

function settingGet(db, key) {
  const row = db.prepare("SELECT value_json FROM settings WHERE key = ?").get(key);
  if (!row) return null;
  try {
    return JSON.parse(row.value_json);
  } catch {
    return null;
  }
}

function settingSet(db, key, value) {
  db.prepare(
    `INSERT INTO settings (key, value_json) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
  ).run(key, JSON.stringify(value));
}

function metaGet(db, key) {
  const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key);
  return row?.value ?? null;
}

function metaSet(db, key, value) {
  db.prepare(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  ).run(key, String(value));
}

function metaDelete(db, key) {
  db.prepare("DELETE FROM meta WHERE key = ?").run(key);
}

export function getProfile() {
  const raw = settingGet(getDb(), USER_PROFILE_KEY);
  return normalizeProfile(raw);
}

/**
 * Merge and persist profile fields. All fields are optional.
 * @param {unknown} input
 */
export function setProfile(input) {
  const db = getDb();
  const next = normalizeProfile({
    ...getProfile(),
    ...(input && typeof input === "object" ? input : {}),
  });
  validateProfile(next);
  settingSet(db, USER_PROFILE_KEY, next);
  return next;
}

export function isOnboardingCompleted() {
  return metaGet(getDb(), ONBOARDING_META_KEY) === "1";
}

export function getProfileState() {
  return {
    profile: getProfile(),
    onboardingCompleted: isOnboardingCompleted(),
  };
}

export function completeOnboarding() {
  metaSet(getDb(), ONBOARDING_META_KEY, "1");
  return getProfileState();
}

export function resetOnboarding() {
  metaDelete(getDb(), ONBOARDING_META_KEY);
  return getProfileState();
}
