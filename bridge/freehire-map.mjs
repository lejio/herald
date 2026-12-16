import { createHash } from "node:crypto";
import { normalizeProfile } from "./profile.mjs";
import { normalizeMaster } from "./cv-master.mjs";

/** Herald statuses that mean "saved / not yet applied" on freehire. */
export const HERALD_PRE_APPLY = new Set(["inbox", "evaluate", "ready"]);

/**
 * Map Herald pipeline status → freehire track stage (or null = saved, no stage).
 * @param {string} heraldStatus
 * @returns {string | null}
 */
export function heraldStatusToFreehireStage(heraldStatus) {
  switch (heraldStatus) {
    case "inbox":
    case "evaluate":
    case "ready":
      return null;
    case "applied":
      return "applied";
    case "interview":
      return "interview";
    case "accepted":
      return "accepted";
    case "rejected":
      return "rejected";
    case "skip":
      return "withdrawn";
    default:
      return null;
  }
}

/**
 * Map freehire stage → Herald status.
 * @param {string | null | undefined} stage
 * @param {{ saved?: boolean, applied?: boolean }} [flags]
 */
export function freehireStageToHeraldStatus(stage, flags = {}) {
  const s = stage == null ? "" : String(stage).trim().toLowerCase();
  switch (s) {
    case "applied":
      return "applied";
    case "screening":
    case "responded":
    case "interview":
    case "offer":
      return "interview";
    case "accepted":
      return "accepted";
    case "rejected":
      return "rejected";
    case "withdrawn":
      return "skip";
    default:
      if (flags.applied) return "applied";
      return "inbox";
  }
}

/**
 * Stable hash for sync comparison.
 * @param {unknown} value
 */
export function syncHash(value) {
  const canonical = JSON.stringify(canonicalize(value));
  return createHash("sha1").update(canonical).digest("hex").slice(0, 16);
}

function canonicalize(value) {
  if (value == null) return null;
  if (Array.isArray(value)) return value.map(canonicalize);
  if (typeof value === "object") {
    const keys = Object.keys(value).sort();
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const k of keys) out[k] = canonicalize(value[k]);
    return out;
  }
  if (typeof value === "string") return value.trim();
  return value;
}

/**
 * Pipeline sync payload for hashing.
 * @param {{ status?: string, note?: string | null }} job
 */
export function pipelineSyncPayload(job) {
  return {
    status: job.status || "inbox",
    note: job.note == null ? "" : String(job.note).trim(),
  };
}

/**
 * Prefer employer url, else freehire apply_url redirect.
 * @param {{ url?: string | null, apply_url?: string | null, public_slug?: string }} job
 */
export function freehireJobUrl(job) {
  const direct = typeof job?.url === "string" ? job.url.trim() : "";
  if (direct) return direct;
  const apply = typeof job?.apply_url === "string" ? job.apply_url.trim() : "";
  if (apply) return apply;
  const slug = typeof job?.public_slug === "string" ? job.public_slug.trim() : "";
  if (slug) return `https://freehire.me/jobs/${encodeURIComponent(slug)}`;
  return "";
}

/**
 * Map a freehire job listing into a Herald offer line.
 * @param {Record<string, any>} job
 */
export function freehireJobToOffer(job) {
  const slug = String(job.public_slug || "").trim();
  const url = freehireJobUrl(job);
  return {
    kind: "offer",
    company: String(job.company || "").trim() || "Unknown",
    title: String(job.title || "").trim() || "Role",
    url,
    location: job.location || null,
    postedAt: job.posted_at || job.created_at || null,
    source: "freehire",
    freehireSlug: slug || undefined,
  };
}

/**
 * Map freehire profile (or export) → Herald profile fields (partial).
 * @param {unknown} remote
 */
export function freehireProfileToHerald(remote) {
  const prefs = remote?.profile ?? remote;
  const about = remote?.about;
  const patch = {};
  if (Array.isArray(prefs?.skills)) patch.background = { skills: prefs.skills };
  if (typeof about?.headline === "string") patch.headline = about.headline;
  if (typeof about?.summary === "string") patch.bio = about.summary;
  return patch;
}

/** Only fields accepted by the Freehire profile import endpoint. */
export function heraldProfileToFreehireImport(heraldProfile) {
  const p = normalizeProfile(heraldProfile);
  return {
    profile: { skills: p.background.skills },
    about: { headline: p.headline, summary: p.bio },
  };
}

function cvDate(value) {
  if (typeof value === "string") return value;
  if (!value?.year) return "";
  return value.month ? `${value.year}-${String(value.month).padStart(2, "0")}` : String(value.year);
}

/**
 * Best-effort map freehire CV JSON → Herald master CV.
 * @param {unknown} remoteCv
 */
export function freehireCvToMaster(remoteCv) {
  const src =
    remoteCv && typeof remoteCv === "object" && !Array.isArray(remoteCv)
      ? /** @type {Record<string, any>} */ (remoteCv)
      : {};
  const body = src.document ?? src.content;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Freehire returned a CV without a document.");
  }

  const experience = Array.isArray(body.experience || body.employments)
    ? (body.experience || body.employments).map((e) => ({
        company: e.company || e.employer || "",
        role: e.role || e.title || "",
        start: cvDate(e.start ?? e.start_date),
        end: cvDate(e.end ?? e.end_date),
        location: e.location,
        current: e.current,
        bullets: Array.isArray(e.bullets || e.highlights)
          ? (e.bullets || e.highlights).map((b) =>
              typeof b === "string" ? { text: b } : { text: b?.text || "" },
            )
          : [],
      }))
    : [];

  const education = Array.isArray(body.education)
    ? body.education.map((e) => ({
        school: e.school || e.institution || "",
        degree: e.degree || "",
        field: e.field || e.field_of_study || "",
        graduation: cvDate(e.graduation ?? e.end ?? e.end_date),
      }))
    : [];

  const skillsRaw = body.skills || [];
  let skills = [];
  if (Array.isArray(skillsRaw)) {
    if (skillsRaw.every((s) => typeof s === "string")) {
      skills = [{ category: "Skills", items: skillsRaw }];
    } else {
      skills = skillsRaw.map((s) => {
        if (s?.items) {
          return { category: s.group || s.category || s.name || "Skills", items: s.items };
        }
        return {
          category: "Skills",
          items: [s?.name || s?.category || String(s)],
        };
      });
    }
  }

  return normalizeMaster({
    headline: body.headline || src.title || "",
    summary: body.summary || body.about || "",
    experience,
    education,
    skills,
    projects: (body.projects || []).map((p) => ({ ...p, url: p.link || p.url })),
    certifications: (body.certifications || []).map((c) => ({
      title: c.name || c.title,
      org: c.issuer || c.org,
      year: cvDate(c.year),
    })),
  });
}
