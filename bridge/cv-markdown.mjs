/**
 * Read a career-ops style `cv.md` into a master CV. No AI: the format is
 * regular, so this is a plain parser and the result is exactly what the file
 * says.
 *
 * Understood sections: Professional Summary, Technical Skills (`- **Group:**
 * a, b, c`), Work Experience and Education (`### Place`, a `**Title** —
 * Location` line, a dates line, then `-` bullets), Projects, Publications
 * (→ awards), and Leadership / Activities (→ awards with detail). Work
 * authorization is reported in `skipped` (it belongs on the Profile).
 */

import { normalizeMaster } from "./cv-master.mjs";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Feb 2025" -> "2025-02". Anything else is kept as written. */
export function monthToIso(raw) {
  const m = String(raw ?? "")
    .trim()
    .match(/^([A-Za-z]{3,9})\.?\s+(\d{4})$/);
  if (!m) return String(raw ?? "").trim();
  const idx = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
  return idx < 0 ? String(raw).trim() : `${m[2]}-${String(idx + 1).padStart(2, "0")}`;
}

/** "Feb 2025 – Present" -> { start, end, current }. */
export function parseDateRange(line) {
  const parts = String(line ?? "")
    .split(/\s+[–—-]\s+/)
    .map((s) => s.trim());
  if (parts.length === 1 && /^\d{4}$|^[A-Za-z]{3,9}\.? \d{4}$/.test(parts[0])) {
    return { start: monthToIso(parts[0]), end: "", current: false };
  }
  if (parts.length !== 2) return null;
  const [a, b] = parts;
  if (!/\d{4}/.test(a)) return null;
  const current = /^(present|current|now)$/i.test(b);
  return { start: monthToIso(a), end: current ? "" : monthToIso(b), current };
}

const plain = (s) =>
  String(s ?? "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** Keep `**bold**` (the renderer understands it), drop other markdown noise. */
const bulletText = (s) =>
  String(s ?? "")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*(?!\*)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();

/** Split `## Heading` sections; text before the first heading is the preamble. */
function sections(md) {
  const out = [{ title: "", lines: [] }];
  for (const line of md.replace(/\r/g, "").split("\n")) {
    const h = line.match(/^##\s+(.+?)\s*$/);
    if (h) out.push({ title: h[1], lines: [] });
    else out[out.length - 1].lines.push(line);
  }
  return out;
}

/** Split a section into `### Place` blocks. */
function blocks(lines) {
  const out = [];
  for (const line of lines) {
    const h = line.match(/^###\s+(.+?)\s*$/);
    if (h) out.push({ title: h[1], lines: [] });
    else if (out.length) out[out.length - 1].lines.push(line);
  }
  return out;
}

const bulletsOf = (lines) =>
  lines
    .map((l) => l.match(/^\s*[-*]\s+(.*\S)\s*$/))
    .filter(Boolean)
    .map((m) => bulletText(m[1]));

/** `**Title** — Location` (the em dash part is optional). */
function titleLine(lines) {
  const i = lines.findIndex((l) => /^\*\*.+\*\*/.test(l.trim()));
  if (i < 0) return { title: "", rest: "", index: -1 };
  const m = lines[i].trim().match(/^\*\*(.+?)\*\*\s*(?:[—–-]\s*(.*))?$/);
  return { title: plain(m?.[1]), rest: plain(m?.[2]), index: i };
}

function parseExperience(lines) {
  return blocks(lines).map((b) => {
    const { title, rest, index } = titleLine(b.lines);
    const after = index < 0 ? b.lines : b.lines.slice(index + 1);
    const dateLine = after.find((l) => l.trim() && !/^\s*[-*]\s/.test(l));
    const range = dateLine ? parseDateRange(dateLine.trim()) : null;
    return {
      company: plain(b.title),
      role: title,
      location: rest,
      start: range?.start ?? "",
      end: range?.end ?? "",
      current: range?.current ?? false,
      bullets: bulletsOf(b.lines),
    };
  });
}

function parseEducation(lines) {
  return blocks(lines).map((b) => {
    const { title, rest, index } = titleLine(b.lines);
    const after = index < 0 ? b.lines : b.lines.slice(index + 1);
    const gpa = after.map((l) => l.match(/^\s*GPA:\s*(.+?)\s*$/i)).find(Boolean)?.[1] ?? "";
    const split = title.match(/^(.+?)\s+in\s+(.+)$/i);
    const grad = rest.replace(/^(graduated|graduating|expected)\s*:?\s*/i, "");
    return {
      school: plain(b.title),
      degree: split ? split[1] : title,
      field: split ? split[2] : "",
      graduation: /\d{4}/.test(grad) ? monthToIso(grad) : "",
      location: /\d{4}/.test(grad) ? "" : rest,
      gpa: plain(gpa),
      details: bulletsOf(b.lines).join(" "),
    };
  });
}

function parseSkills(lines) {
  const groups = [];
  for (const raw of bulletsOf(lines)) {
    const m = raw.match(/^\*\*(.+?):?\*\*:?\s*(.+)$/);
    const category = m ? plain(m[1]).replace(/:$/, "") : "";
    const body = (m ? m[2] : raw).replace(/\.$/, "");
    const items = body
      .split(/,(?![^()]*\))/)
      .map((s) => plain(s))
      .filter(Boolean);
    if (items.length) groups.push({ category, items });
  }
  return groups;
}

function parseProjects(lines) {
  return blocks(lines).map((b) => {
    const url = b.lines.join("\n").match(/\]\((https?:[^)\s]+)\)/)?.[1] ?? "";
    return { name: plain(b.title), url, tech: "", bullets: bulletsOf(b.lines) };
  });
}

/** Publications / leadership bullets → award rows (`**Title:** detail`). */
function parseCreditBullets(lines) {
  return bulletsOf(lines).map((raw) => {
    const year = raw.match(/\b(19|20)\d{2}\b/g)?.at(-1) ?? "";
    const bold = raw.match(/^\*\*(.+?)\*\*\s*:?\s*(.*)$/);
    if (bold) {
      return { title: plain(bold[1]).replace(/[.:]$/, ""), org: "", year, detail: plain(bold[2]) };
    }
    return { title: plain(raw), org: "", year, detail: "" };
  });
}

/**
 * @param {string} md
 * @returns {{ master: ReturnType<typeof normalizeMaster>, skipped: string[], contact: { email: string, links: string[] }, counts: Record<string, number> }}
 */
export function parseCareerOpsCv(md) {
  const all = sections(String(md ?? ""));
  const preamble = all[0].lines.join("\n");
  const raw = { summary: "", experience: [], projects: [], education: [], skills: [], awards: [] };
  const skipped = [];

  for (const s of all.slice(1)) {
    const t = s.title.toLowerCase();
    if (/summary|profile|about/.test(t)) raw.summary = s.lines.map((l) => l.trim()).filter(Boolean).join(" ");
    else if (/skill/.test(t)) raw.skills = parseSkills(s.lines);
    else if (/experience|employment/.test(t)) raw.experience = parseExperience(s.lines);
    else if (/education/.test(t)) raw.education = parseEducation(s.lines);
    else if (/project/.test(t)) raw.projects = parseProjects(s.lines);
    else if (/publication|presentation|leadership|activit/.test(t)) raw.awards.push(...parseCreditBullets(s.lines));
    else if (s.lines.some((l) => l.trim())) skipped.push(s.title);
  }

  const master = normalizeMaster(raw);
  return {
    master,
    skipped,
    contact: {
      email: preamble.match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] ?? "",
      links: [...preamble.matchAll(/https?:\/\/\S+/g)].map((m) => m[0]),
    },
    counts: {
      experience: master.experience.length,
      projects: master.projects.length,
      education: master.education.length,
      skills: master.skills.length,
      awards: master.awards.length,
      bullets: master.experience.reduce((n, e) => n + e.bullets.length, 0),
    },
  };
}
