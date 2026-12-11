/**
 * The generic CV template: composes a document from profile + master + recipe
 * and renders it as one self-contained HTML page.
 *
 * Why HTML rather than LaTeX: Chrome is already required for Apply mode, so no
 * TeX toolchain has to be installed, the layout can be measured exactly as it
 * will print (which the page-fit engine relies on), and the PDF text layer is
 * plain and selectable for ATS parsers. Single column, system fonts, native
 * list bullets, no letter-spacing: nothing that scrambles text extraction.
 *
 * Everything here is pure (no I/O) so it is cheap to test.
 */

import { HEADLINE_FIELD_ID, NAME_FIELD_ID, visibleContact } from "../shared/cv-personal.mjs";
import { PAPERS } from "./cv-recipe.mjs";

/** Paper sizes in inches. */
export const PAPER = {
  letter: { w: 8.5, h: 11, css: "Letter" },
  a4: { w: 210 / 25.4, h: 297 / 25.4, css: "A4" },
};

/**
 * Density ladder. Level 0 is the comfortable default; higher levels squeeze
 * type, leading, margins and gaps together, never below a readable floor
 * (9.5pt body). The fit engine walks this ladder before it removes content.
 */
export const LEVELS = [
  { font: 10.5, lh: 1.4, margin: 0.7, secGap: 11, entryGap: 6, liGap: 1.5, name: 22 },
  { font: 10.25, lh: 1.35, margin: 0.65, secGap: 10, entryGap: 5, liGap: 1.2, name: 21 },
  { font: 10, lh: 1.3, margin: 0.6, secGap: 9, entryGap: 4.5, liGap: 1, name: 20 },
  { font: 9.75, lh: 1.25, margin: 0.52, secGap: 8, entryGap: 4, liGap: 0.8, name: 19 },
  { font: 9.5, lh: 1.2, margin: 0.45, secGap: 7, entryGap: 3, liGap: 0.5, name: 18 },
];

const FONT_STACKS = {
  sans: '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif',
  serif: 'Georgia, "Times New Roman", "Liberation Serif", serif',
};

const ACCENT_COLORS = { ink: "#111111", blue: "#1d4ed8", teal: "#0f766e", burgundy: "#9f1239" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function escapeHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Escape first, then turn `**bold**` into <strong>. The order is the safety property. */
export function inline(s) {
  return escapeHtml(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

/** `2022-06` becomes `Jun 2022`; anything else is shown as typed. */
export function formatDate(value) {
  const v = String(value ?? "").trim();
  const m = v.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (m && Number(m[2]) >= 1 && Number(m[2]) <= 12) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return v;
}

function dateRange(start, end, current) {
  const s = formatDate(start);
  const e = current ? "Present" : formatDate(end);
  if (s && e) return `${s} \u2013 ${e}`;
  return s || e || "";
}

/**
 * Build the document the template prints. Items the recipe hides are removed
 * here, so the fit engine only ever reasons about what the user asked for.
 *
 * @param {{ profile: Record<string, any>, master: Record<string, any>, recipe: ReturnType<import("./cv-recipe.mjs").normalizeRecipe> }} input
 */
export function composeDoc({ profile, master, recipe }) {
  const hidden = new Set(recipe.hidden);
  const keep = (x) => !hidden.has(x.id);
  const keepBullets = (bs) => bs.filter(keep);

  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ").trim();
  const showName = name ? !hidden.has(NAME_FIELD_ID) : true;
  const headlineRaw = recipe.headline ?? (master.headline || profile?.headline || "");
  const headline = hidden.has(HEADLINE_FIELD_ID) ? "" : headlineRaw;

  const summaryText =
    recipe.summaryMode === "none" ? "" : recipe.summaryMode === "custom" ? recipe.summaryText : master.summary;

  const experience = master.experience.filter(keep).map((e) => ({
    id: e.id,
    kind: "experience",
    company: e.company,
    role: e.role,
    location: e.location,
    dates: dateRange(e.start, e.end, e.current),
    bullets: keepBullets(e.bullets),
  }));
  const projects = master.projects.filter(keep).map((p) => ({
    id: p.id,
    kind: "project",
    name: p.name,
    url: p.url,
    tech: p.tech,
    bullets: keepBullets(p.bullets),
  }));
  const education = master.education.filter(keep).map((e) => ({
    id: e.id,
    kind: "education",
    school: e.school,
    degree: [e.degree, e.field].filter(Boolean).join(", "),
    location: e.location,
    graduation: formatDate(e.graduation),
    gpa: e.gpa,
    details: e.details,
  }));
  const skills = master.skills.filter(keep).map((s) => ({ id: s.id, kind: "skill", category: s.category, items: s.items.join(", ") }));
  const certifications = master.certifications.filter(keep).map((c) => ({ ...c, kind: "cert" }));
  const awards = master.awards.filter(keep).map((a) => ({ ...a, kind: "award" }));

  const sections = [
    { key: "experience", title: "Experience", items: experience },
    { key: "projects", title: "Projects", items: projects },
    { key: "education", title: "Education", items: education },
    { key: "skills", title: "Skills", items: skills },
    { key: "certifications", title: "Certifications", items: certifications },
    { key: "awards", title: "Awards & activities", items: awards },
  ];
  if (recipe.educationFirst) {
    const i = sections.findIndex((s) => s.key === "education");
    sections.unshift(...sections.splice(i, 1));
  }

  return {
    paper: PAPERS.includes(recipe.paper) ? recipe.paper : "letter",
    font: recipe.font,
    accent: recipe.accent,
    header: { name: showName ? name : "", showName, headline, contact: visibleContact(profile, hidden) },
    summary: summaryText && !hidden.has("summary") ? { id: "summary", text: summaryText } : null,
    sections: sections.filter((s) => s.items.length),
  };
}

/** Every unit that can be hidden, with a label for reports. Used by tests and the UI. */
export function docUnits(doc) {
  const units = [];
  if (doc.summary) units.push({ id: "summary", kind: "summary", label: "Summary" });
  for (const s of doc.sections) {
    for (const it of s.items) {
      units.push({ id: it.id, kind: it.kind, label: itemLabel(it) });
      for (const b of it.bullets ?? []) units.push({ id: b.id, kind: "bullet", label: b.text.slice(0, 80), parent: it.id });
    }
  }
  return units;
}

export function itemLabel(it) {
  switch (it.kind) {
    case "experience":
      return [it.role, it.company].filter(Boolean).join(" at ") || "Experience";
    case "project":
      return it.name || "Project";
    case "education":
      return it.school || it.degree || "Education";
    case "skill":
      return it.category || "Skills";
    default:
      return it.title || "Item";
  }
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

function css(doc, level) {
  const L = LEVELS[Math.max(0, Math.min(LEVELS.length - 1, level))];
  const paper = PAPER[doc.paper];
  const accent = ACCENT_COLORS[doc.accent] ?? ACCENT_COLORS.ink;
  const width = +(paper.w - 2 * L.margin).toFixed(4);
  return `
@page { size: ${paper.css}; margin: ${L.margin}in; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body {
  font-family: ${FONT_STACKS[doc.font] ?? FONT_STACKS.sans};
  font-size: ${L.font}pt; line-height: ${L.lh}; color: #111;
  font-variant-ligatures: none; -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.cv { width: ${width}in; display: flow-root; }
a { color: inherit; text-decoration: none; }
strong { font-weight: 700; }
.head { text-align: center; margin-bottom: ${L.secGap}pt; }
.head h1 { margin: 0; font-size: ${L.name}pt; line-height: 1.15; font-weight: 700; color: ${accent}; }
.headline { margin: 1pt 0 0; font-size: ${L.font + 0.5}pt; }
.contact { margin: 3pt 0 0; font-size: ${L.font - 0.5}pt; color: #333; }
.sec { margin-top: ${L.secGap}pt; }
.sec h2 {
  margin: 0 0 ${L.entryGap}pt; padding-bottom: 1.5pt; border-bottom: 0.75pt solid ${accent};
  font-size: ${L.font}pt; line-height: 1.2; font-weight: 700; text-transform: uppercase; color: ${accent};
}
.summary { margin: 0; }
.entry { margin-top: ${L.entryGap}pt; }
.entry:first-of-type { margin-top: 0; }
.row { display: flex; justify-content: space-between; align-items: baseline; gap: 12pt; }
.row .l { min-width: 0; }
.row .r { flex: none; text-align: right; white-space: nowrap; }
.sub { font-style: italic; }
.muted { color: #333; }
.entry ul { margin: 1.5pt 0 0; padding-left: 13pt; }
.entry li { margin: 0 0 ${L.liGap}pt; padding: 0; overflow-wrap: break-word; }
.entry li:last-child { margin-bottom: 0; }
.entry { break-inside: auto; }
li, .row { break-inside: avoid; }
.line { margin: 0; }
.skill b { font-weight: 700; }
`;
}

function renderItem(it) {
  const id = escapeHtml(it.id);
  switch (it.kind) {
    case "experience": {
      const lis = it.bullets.map((b) => `<li data-unit="${escapeHtml(b.id)}">${inline(b.text)}</li>`).join("");
      return `<article class="entry" data-unit="${id}">
<div class="row"><span class="l"><strong>${escapeHtml(it.company || it.role)}</strong></span><span class="r">${escapeHtml(it.dates)}</span></div>
${it.company && (it.role || it.location) ? `<div class="row sub"><span class="l">${escapeHtml(it.role)}</span><span class="r">${escapeHtml(it.location)}</span></div>` : ""}
${lis ? `<ul>${lis}</ul>` : ""}</article>`;
    }
    case "project": {
      const lis = it.bullets.map((b) => `<li data-unit="${escapeHtml(b.id)}">${inline(b.text)}</li>`).join("");
      const title = it.url
        ? `<a href="${escapeHtml(it.url)}"><strong>${escapeHtml(it.name)}</strong></a>`
        : `<strong>${escapeHtml(it.name)}</strong>`;
      return `<article class="entry" data-unit="${id}">
<div class="row"><span class="l">${title}</span><span class="r muted">${escapeHtml(it.tech)}</span></div>
${lis ? `<ul>${lis}</ul>` : ""}</article>`;
    }
    case "education":
      return `<article class="entry" data-unit="${id}">
<div class="row"><span class="l"><strong>${escapeHtml(it.school || it.degree)}</strong></span><span class="r">${escapeHtml(it.graduation)}</span></div>
${it.school && (it.degree || it.location) ? `<div class="row sub"><span class="l">${escapeHtml(it.degree)}${it.gpa ? ` \u00b7 GPA ${escapeHtml(it.gpa)}` : ""}</span><span class="r">${escapeHtml(it.location)}</span></div>` : ""}
${it.details ? `<p class="line muted">${inline(it.details)}</p>` : ""}</article>`;
    case "skill":
      return `<p class="line skill" data-unit="${id}">${it.category ? `<b>${escapeHtml(it.category)}:</b> ` : ""}${escapeHtml(it.items)}</p>`;
    default:
      return `<p class="line" data-unit="${id}"><strong>${escapeHtml(it.title)}</strong>${it.org ? `, ${escapeHtml(it.org)}` : ""}${it.year ? ` (${escapeHtml(it.year)})` : ""}${it.detail ? ` — ${escapeHtml(it.detail)}` : ""}</p>`;
  }
}

/**
 * Render the document at one density level, leaving out `hidden` unit ids.
 * Hiding an entry hides its bullets. A section with nothing left disappears,
 * header included.
 *
 * @param {ReturnType<typeof composeDoc>} doc
 * @param {{ level?: number, hidden?: Iterable<string> }} [opts]
 */
export function renderCvHtml(doc, { level = 0, hidden = [] } = {}) {
  const gone = new Set(hidden);
  const { name, showName = true, headline, contact } = doc.header;
  const nameHtml = showName ? `<h1>${escapeHtml(name || "Your name")}</h1>` : "";
  const headlineHtml = headline ? `<p class="headline">${escapeHtml(headline)}</p>` : "";
  const contactHtml = contact.length
    ? `<p class="contact">${contact.map((c) => (c.href ? `<a href="${escapeHtml(c.href)}">${escapeHtml(c.text)}</a>` : escapeHtml(c.text))).join(" \u00b7 ")}</p>`
    : "";
  const head = nameHtml || headlineHtml || contactHtml ? `<header class="head">${nameHtml}${headlineHtml}${contactHtml}</header>` : "";

  const summary =
    doc.summary && !gone.has("summary")
      ? `<section class="sec" data-sec="summary"><h2>Summary</h2><p class="summary" data-unit="summary">${inline(doc.summary.text)}</p></section>`
      : "";

  const sections = doc.sections
    .map((s) => {
      const items = s.items
        .filter((it) => !gone.has(it.id))
        .map((it) => (it.bullets ? { ...it, bullets: it.bullets.filter((b) => !gone.has(b.id)) } : it));
      if (!items.length) return "";
      return `<section class="sec" data-sec="${s.key}"><h2>${escapeHtml(s.title)}</h2>${items.map(renderItem).join("\n")}</section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(name ? `${name} CV` : "CV")}</title>
<style>${css(doc, level)}</style></head>
<body><main class="cv" data-level="${level}">
${head}
${summary}
${sections}
</main></body></html>`;
}
