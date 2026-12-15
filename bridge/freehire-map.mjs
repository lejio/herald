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
  const src =
    remote && typeof remote === "object" && !Array.isArray(remote)
      ? /** @type {Record<string, any>} */ (remote)
      : {};
  const nested =
    src.profile && typeof src.profile === "object" ? src.profile : src;

  /** @type {Record<string, any>} */
  const out = {};
  const first =
    nested.first_name || nested.firstName || nested.given_name || "";
  const last =
    nested.last_name || nested.lastName || nested.family_name || "";
  const name = nested.name || nested.full_name || "";
  if (first || last) {
    out.firstName = String(first || "").trim();
    out.lastName = String(last || "").trim();
  } else if (name) {
    out.name = String(name).trim();
  }
  if (nested.email) out.email = String(nested.email).trim();
  if (nested.phone) out.phone = String(nested.phone).trim();
  if (nested.headline) out.headline = String(nested.headline).trim();
  if (nested.location) out.location = String(nested.location).trim();
  if (nested.linkedin || nested.linkedin_url) {
    out.linkedin = String(nested.linkedin || nested.linkedin_url).trim();
  }
  if (nested.github || nested.github_url) {
    out.github = String(nested.github || nested.github_url).trim();
  }
  if (nested.website || nested.site) {
    out.website = String(nested.website || nested.site).trim();
  }
  if (nested.bio || nested.summary) {
    out.bio = String(nested.bio || nested.summary).trim();
  }
  if (nested.timezone) out.timezone = String(nested.timezone).trim();

  const skills = nested.skills || nested.skill_tags || nested.background?.skills;
  if (Array.isArray(skills) && skills.length) {
    out.background = {
      skills: skills
        .map((s) => (typeof s === "string" ? s : s?.name || s?.slug || ""))
        .map((s) => String(s).trim())
        .filter(Boolean),
    };
  }

  return normalizeProfile(out);
}

/**
 * Build a freehire import-ish payload from Herald profile.
 * Best-effort: import endpoint may accept a subset.
 * @param {Record<string, any>} heraldProfile
 */
export function heraldProfileToFreehireImport(heraldProfile) {
  const p = normalizeProfile(heraldProfile);
  return {
    first_name: p.firstName || "",
    last_name: p.lastName || "",
    email: p.email || "",
    phone: p.phone || "",
    headline: p.headline || "",
    location: p.location || "",
    linkedin: p.linkedin || "",
    github: p.github || "",
    website: p.website || "",
    bio: p.bio || "",
    timezone: p.timezone || "",
    skills: Array.isArray(p.background?.skills) ? p.background.skills : [],
  };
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
  const body = src.content && typeof src.content === "object" ? src.content : src;

  const experience = Array.isArray(body.experience || body.employments)
    ? (body.experience || body.employments).map((e) => ({
        company: e.company || e.employer || "",
        role: e.role || e.title || "",
        start: e.start || e.start_date || "",
        end: e.end || e.end_date || "",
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
        graduation: e.graduation || e.end || e.end_date || "",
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
          return { category: s.category || s.name || "Skills", items: s.items };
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
    projects: Array.isArray(body.projects) ? body.projects : [],
  });
}

/**
 * Build a freehire CV PATCH body from Herald master (best-effort).
 * @param {Record<string, any>} master
 */
export function masterToFreehireCvPatch(master) {
  const m = normalizeMaster(master);
  return {
    content: {
      headline: m.headline,
      summary: m.summary,
      experience: (m.experience || []).map((e) => ({
        company: e.company,
        title: e.role,
        role: e.role,
        start: e.start,
        end: e.end,
        bullets: (e.bullets || []).map((b) => b.text),
      })),
      education: (m.education || []).map((e) => ({
        school: e.school,
        degree: e.degree,
        field: e.field,
        graduation: e.graduation,
      })),
      skills: (m.skills || []).flatMap((g) => g.items || []),
      projects: m.projects || [],
    },
  };
}
