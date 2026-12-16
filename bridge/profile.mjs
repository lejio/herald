import { getDb } from "./db.mjs";
import { readMasterSync } from "./cv-master.mjs";

export const USER_PROFILE_KEY = "user_profile";
export const ONBOARDING_META_KEY = "onboarding_completed";
export const ONBOARDING_STEP_KEY = "onboarding_step";

/** Flat identity / contact fields (kept flat: the apply matcher reads them). */
export const PROFILE_FIELDS = [
  "profileName",
  "firstName",
  "middleName",
  "lastName",
  "preferredName",
  "pronouns",
  "email",
  "phone",
  "website",
  "portfolio",
  "linkedin",
  "location",
  "headline",
  "github",
  "bio",
  "timezone",
  "willingToRelocate",
];

export const PROFILE_VERSION = 2;

export const ADDRESS_FIELDS = ["line1", "line2", "city", "region", "postalCode", "country"];
export const AUTHORIZATION_FIELDS = [
  "authorizedToWork",
  "workCountry",
  "requiresSponsorship",
  "futureSponsorship",
  "status",
  "statusOther",
  "expiry",
  "startDate",
  "noticePeriod",
];
export const BACKGROUND_SCALARS = [
  "currentTitle",
  "currentCompany",
  "yearsExperience",
  "desiredSalary",
  "salaryCurrency",
  "workMode",
  "employmentType",
];
export const EDUCATION_FIELDS = ["school", "degree", "field", "graduation", "gpa"];
export const SELF_ID_FIELDS = [
  "gender",
  "race",
  "hispanic",
  "veteran",
  "disability",
  "lgbtq",
  "countryOfOrigin",
  "citizenship",
];

const MAX_TEXT = 5000;
const MAX_LINKS = 20;
const MAX_EDU = 10;
const MAX_SKILLS = 80;
const MAX_ANSWERS = 50;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_RE = /^https?:\/\/.+/i;
const DATE_RE = /^\d{4}-\d{2}(-\d{2})?$/;
/** Unique local Profile name: letters, numbers, . _ - ; no spaces. */
const PROFILE_NAME_RE = /^[a-zA-Z0-9._-]+$/;

function str(value) {
  return value == null ? "" : String(value).trim().slice(0, MAX_TEXT);
}

function pickStrings(input, keys) {
  /** @type {Record<string, string>} */
  const out = {};
  const src = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  for (const key of keys) out[key] = str(src[key]);
  return out;
}

export function emptyProfile() {
  /** @type {Record<string, any>} */
  const profile = { version: PROFILE_VERSION };
  for (const key of PROFILE_FIELDS) profile[key] = "";
  profile.address = pickStrings({}, ADDRESS_FIELDS);
  profile.links = [];
  profile.authorization = pickStrings({}, AUTHORIZATION_FIELDS);
  profile.background = {
    ...pickStrings({}, BACKGROUND_SCALARS),
    education: [],
    skills: [],
  };
  profile.selfId = pickStrings({}, SELF_ID_FIELDS);
  profile.answers = [];
  return profile;
}

/** "City, Region" built from the structured address when `location` is empty. */
export function locationFromAddress(address) {
  return [address?.city, address?.region].filter(Boolean).join(", ");
}

/**
 * Coerce any stored/legacy/partial value into a complete v2 profile.
 * @param {unknown} value
 */
export function normalizeProfile(value) {
  const base = emptyProfile();
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const input = /** @type {Record<string, any>} */ (value);
  for (const key of PROFILE_FIELDS) {
    if (key in input && input[key] != null) base[key] = str(input[key]);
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

  base.address = pickStrings(input.address, ADDRESS_FIELDS);
  base.authorization = pickStrings(input.authorization, AUTHORIZATION_FIELDS);
  base.selfId = pickStrings(input.selfId, SELF_ID_FIELDS);

  base.links = (Array.isArray(input.links) ? input.links : [])
    .slice(0, MAX_LINKS)
    .map((l) => ({ label: str(l?.label), url: str(l?.url) }))
    .filter((l) => l.label || l.url);

  const bg = input.background && typeof input.background === "object" ? input.background : {};
  base.background = {
    ...pickStrings(bg, BACKGROUND_SCALARS),
    education: (Array.isArray(bg.education) ? bg.education : [])
      .slice(0, MAX_EDU)
      .map((e) => pickStrings(e, EDUCATION_FIELDS))
      .filter((e) => Object.values(e).some(Boolean)),
    skills: (Array.isArray(bg.skills) ? bg.skills : [])
      .map((x) => str(x))
      .filter(Boolean)
      .slice(0, MAX_SKILLS),
  };

  base.answers = (Array.isArray(input.answers) ? input.answers : [])
    .slice(0, MAX_ANSWERS)
    .map((a, i) => ({
      id: str(a?.id) || `a${i + 1}`,
      question: str(a?.question),
      answer: str(a?.answer),
    }))
    .filter((a) => a.question || a.answer);

  if (!base.location && locationFromAddress(base.address)) {
    base.location = locationFromAddress(base.address);
  }
  return base;
}

/**
 * @param {Record<string, any>} profile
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
  for (const key of ["website", "portfolio", "linkedin", "github"]) {
    const value = profile[key];
    if (value && !URL_RE.test(value)) {
      throw new Error(
        `${key[0].toUpperCase()}${key.slice(1)} must start with http:// or https://`,
      );
    }
  }
  for (const link of profile.links || []) {
    if (link.url && !URL_RE.test(link.url)) {
      throw new Error(`Link "${link.label || link.url}" must start with http:// or https://`);
    }
  }
  for (const key of ["expiry", "startDate"]) {
    const value = profile.authorization?.[key];
    if (value && !DATE_RE.test(value)) {
      throw new Error(`Authorization ${key === "expiry" ? "expiry" : "start"} date must look like YYYY-MM-DD`);
    }
  }
}

function isPlainObject(v) {
  return v != null && typeof v === "object" && !Array.isArray(v);
}

/** Merge one level deep for the nested section objects; arrays replace. */
function mergeProfile(current, patch) {
  const out = { ...current };
  for (const [key, value] of Object.entries(patch || {})) {
    if (isPlainObject(value) && isPlainObject(current[key])) {
      out[key] = { ...current[key], ...value };
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** 0-100 share of the commonly-asked fields that are filled. */
export function profileCompleteness(profile) {
  const p = normalizeProfile(profile);
  const checks = [
    p.firstName,
    p.lastName,
    p.email,
    p.phone,
    p.location || p.address.city,
    p.linkedin,
    p.authorization.authorizedToWork,
    p.authorization.requiresSponsorship,
    p.background.currentTitle,
    p.background.education.length ? "x" : "",
  ];
  const done = checks.filter(Boolean).length;
  return Math.round((done / checks.length) * 100);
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
  const profile = normalizeProfile(raw);
  const master = readMasterSync();
  if (!master) return profile; // Legacy facts remain available until the master is saved.
  const current = master.experience.find((job) => job.current);
  profile.headline = master.headline;
  profile.bio = master.summary;
  profile.background.currentTitle = current?.role || "";
  profile.background.currentCompany = current?.company || "";
  profile.background.education = master.education.map(({ school, degree, field, graduation, gpa }) => ({ school, degree, field, graduation, gpa }));
  profile.background.skills = [...new Set(master.skills.flatMap((group) => group.items))];
  return profile;
}

/**
 * Merge and persist profile fields. All fields are optional.
 * @param {unknown} input
 */
export function setProfile(input) {
  const db = getDb();
  const current = getProfile();
  const patch = isPlainObject(input) ? input : {};
  const merged = mergeProfile(current, patch);
  // Legacy profiles store the derived location alongside the address.
  // Recompute it when the address changes, while preserving a custom location.
  if (current.location === locationFromAddress(current.address) && merged.location === current.location) {
    merged.location = "";
  }
  const next = normalizeProfile(merged);
  validateProfile(next);
  // Career fields remain in the response for existing autofill clients, but
  // once a master exists they must never be persisted as a competing copy.
  if (readMasterSync()) {
    delete next.headline;
    delete next.bio;
    for (const key of ["currentTitle", "currentCompany", "education", "skills"]) delete next.background[key];
  }
  if (next.location === locationFromAddress(next.address)) delete next.location;
  settingSet(db, USER_PROFILE_KEY, next);
  return getProfile();
}

export function isOnboardingCompleted() {
  return metaGet(getDb(), ONBOARDING_META_KEY) === "1";
}

export function getOnboardingStep() {
  const n = Number(metaGet(getDb(), ONBOARDING_STEP_KEY));
  return Number.isInteger(n) && n > 0 ? n : 0;
}

/** Remember how far through setup the user got so it can be resumed. */
export function setOnboardingStep(step) {
  const n = Math.max(0, Math.min(50, Math.trunc(Number(step) || 0)));
  metaSet(getDb(), ONBOARDING_STEP_KEY, n);
  return n;
}

export function getProfileState() {
  const profile = getProfile();
  return {
    profile,
    onboardingCompleted: isOnboardingCompleted(),
    onboardingStep: getOnboardingStep(),
    completeness: profileCompleteness(profile),
  };
}

export function completeOnboarding() {
  metaSet(getDb(), ONBOARDING_META_KEY, "1");
  metaDelete(getDb(), ONBOARDING_STEP_KEY);
  return getProfileState();
}

export function resetOnboarding() {
  metaDelete(getDb(), ONBOARDING_META_KEY);
  metaDelete(getDb(), ONBOARDING_STEP_KEY);
  return getProfileState();
}
