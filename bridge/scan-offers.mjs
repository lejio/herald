/**
 * Live offer lines from career-ops scanners (`{"kind":"offer",...}` on stderr).
 */

/**
 * @param {string} line
 * @returns {{
 *   kind: 'offer',
 *   company: string,
 *   title: string,
 *   url: string,
 *   location?: string | null,
 *   postedAt?: string | null,
 *   source?: string,
 * } | null}
 */
export function parseLiveOfferLine(line) {
  const raw = String(line || "").trim();
  const start = raw.indexOf("{");
  if (start < 0) return null;
  let ev;
  try {
    ev = JSON.parse(raw.slice(start));
  } catch {
    return null;
  }
  if (!ev || ev.kind !== "offer") return null;
  const url = typeof ev.url === "string" ? ev.url.trim() : "";
  const company = typeof ev.company === "string" ? ev.company.trim() : "";
  const title = typeof ev.title === "string" ? ev.title.trim() : "";
  if (!url || !company || !title) return null;
  return {
    kind: "offer",
    company,
    title,
    url,
    location: ev.location || null,
    postedAt: ev.postedAt || null,
    source: typeof ev.source === "string" ? ev.source : "",
    freehireSlug:
      typeof ev.freehireSlug === "string" ? ev.freehireSlug.trim() : "",
  };
}

/**
 * @param {{
 *   company?: string,
 *   title?: string,
 *   role?: string,
 *   url: string,
 *   location?: string | null,
 *   postedAt?: string | null,
 *   source?: string,
 *   freehireSlug?: string,
 * }} offer
 */
export function offerToInboxJob(offer) {
  /** @type {Record<string, string> | undefined} */
  let labels;
  const source = offer.source && String(offer.source).trim();
  const slug = offer.freehireSlug && String(offer.freehireSlug).trim();
  if (source || slug) {
    labels = {};
    if (source) labels.source = source;
    if (slug) labels.freehireSlug = slug;
  }
  /** @type {Record<string, string> | undefined} */
  let externalIds;
  if (slug) {
    externalIds = { freehireSlug: slug };
  }
  return {
    url: String(offer.url || "").trim(),
    company: String(offer.company || "").trim() || "Unknown",
    role: String(offer.title || offer.role || "").trim() || "Role",
    location: offer.location || undefined,
    postedAt: offer.postedAt || undefined,
    status: "inbox",
    done: false,
    labels,
    externalIds,
  };
}
