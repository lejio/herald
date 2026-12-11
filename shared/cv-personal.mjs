/**
 * Personal details that can appear in a CV header. Each field has a stable id
 * the recipe stores in `hidden`, the same way it hides a role or a bullet.
 * Only fields that actually have a value are listed.
 */

export const NAME_FIELD_ID = "contact:name";
export const HEADLINE_FIELD_ID = "contact:headline";

/** How many contact lines the header will print. Name and headline are separate. */
export const CONTACT_LINE_LIMIT = 7;

const LINK_KEYS = [
  ["linkedin", "LinkedIn"],
  ["github", "GitHub"],
  ["portfolio", "Portfolio"],
  ["website", "Website"],
];

const text = (v) => String(v ?? "").trim();
const shortUrl = (u) => text(u).replace(/^https?:\/\/(www\.)?/i, "").replace(/\/+$/, "");

/**
 * @param {Record<string, any> | null | undefined} profile
 * @returns {{ id: string, kind: "name" | "contact", label: string, text: string, href?: string }[]}
 */
export function personalFields(profile) {
  const p = profile || {};
  /** @type {{ id: string, kind: "name" | "contact", label: string, text: string, href?: string }[]} */
  const fields = [];
  const seen = new Set();
  const push = (field) => {
    if (!field.text || seen.has(field.id)) return;
    seen.add(field.id);
    fields.push(field);
  };

  const name = [p.firstName, p.lastName].map(text).filter(Boolean).join(" ");
  push({ id: NAME_FIELD_ID, kind: "name", label: "Name", text: name });

  const email = text(p.email);
  if (email) push({ id: "contact:email", kind: "contact", label: "Email", text: email, href: `mailto:${email}` });

  const phone = text(p.phone);
  if (phone) push({ id: "contact:phone", kind: "contact", label: "Phone", text: phone });

  const place = text(p.location) || [p.address?.city, p.address?.region].map(text).filter(Boolean).join(", ");
  if (place) push({ id: "contact:location", kind: "contact", label: "Location", text: place });

  for (const [key, label] of LINK_KEYS) {
    const url = text(p[key]);
    if (url) push({ id: `contact:${key}`, kind: "contact", label, text: shortUrl(url), href: url });
  }

  for (const link of Array.isArray(p.links) ? p.links : []) {
    const url = text(link?.url);
    if (!url) continue;
    const label = text(link?.label) || "Link";
    push({ id: `contact:link:${url}`, kind: "contact", label, text: text(link?.label) || shortUrl(url), href: url });
  }

  return fields;
}

/**
 * Header rows for the studio checklist: profile fields, plus the headline
 * when this CV has one (from the recipe, the master, or the profile).
 *
 * @param {Record<string, any> | null | undefined} profile
 * @param {unknown} headline
 * @returns {{ id: string, kind: "name" | "headline" | "contact", label: string, text: string }[]}
 */
export function personalChecklist(profile, headline) {
  const rows = personalFields(profile).map(({ id, kind, label, text: value }) => ({ id, kind, label, text: value }));
  const line = text(headline);
  if (!line) return rows;
  const nameAt = rows.findIndex((row) => row.id === NAME_FIELD_ID);
  rows.splice(nameAt + 1, 0, { id: HEADLINE_FIELD_ID, kind: "headline", label: "Headline", text: line });
  return rows;
}

/**
 * Contact lines to print, in profile order, without hidden or repeated links.
 * @param {Record<string, any> | null | undefined} profile
 * @param {Iterable<string>} hidden
 */
export function visibleContact(profile, hidden) {
  const gone = hidden instanceof Set ? hidden : new Set(hidden || []);
  const seen = new Set();
  /** @type {{ id: string, text: string, href?: string }[]} */
  const items = [];
  for (const field of personalFields(profile)) {
    if (field.kind !== "contact" || gone.has(field.id)) continue;
    const key = (field.href || field.text).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(field.href ? { id: field.id, text: field.text, href: field.href } : { id: field.id, text: field.text });
    if (items.length >= CONTACT_LINE_LIMIT) break;
  }
  return items;
}
