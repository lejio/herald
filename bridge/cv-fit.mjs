/**
 * Page-fit engine: makes a CV respect a page budget without anyone (human or
 * AI) editing it in a loop.
 *
 * Content is never rewritten and nothing is invented. The engine has exactly
 * two levers, used in this order:
 *
 *   1. Density: walk the ladder in `LEVELS` (type, leading, margins, gaps)
 *      and take the most comfortable level that fits.
 *   2. Trim: if even the tightest level overflows, hide the least valuable
 *      units, one at a time in a fixed priority order, and fit again. Every
 *      experience entry always keeps its first bullet, and skills, education,
 *      the summary's last-resort position and any pinned unit are protected.
 *
 * Height is measured by whoever calls it (a real browser in production, a fake
 * in tests), so the same logic is exercised by both. Because fewer units and
 * lower density can only shrink the page, both searches are binary searches:
 * a handful of measurements, not one per bullet.
 */

import { LEVELS, PAPER } from "./cv-render.mjs";

/** Slack so a last line that lands on the edge is not clipped. */
export const DEFAULT_SAFETY = 0.985;

/** Content area of one page at a density level, in CSS px (96 per inch). */
export function pageCapacityPx(paperKey, level) {
  const paper = PAPER[paperKey] ?? PAPER.letter;
  const L = LEVELS[Math.max(0, Math.min(LEVELS.length - 1, level))];
  return (paper.h - 2 * L.margin) * 96;
}

/**
 * Units in the order they are given up. The first entry goes first.
 *
 * Cost says how much the document would miss a unit: positional by default
 * (later bullets, older roles and side sections cost less), or driven by
 * `relevance` (0..1 per unit id) when a caller can say what matters for a job.
 *
 * @param {ReturnType<typeof import("./cv-render.mjs").composeDoc>} doc
 * @param {{ pinned?: Iterable<string>, relevance?: Record<string, number> }} [opts]
 * @returns {{ id: string, kind: string, label: string, cost: number, parent?: string }[]}
 */
export function planDrops(doc, { pinned = [], relevance = {} } = {}) {
  const pin = new Set(pinned);
  const out = [];
  const rel = (id) => (typeof relevance[id] === "number" ? Math.min(1, Math.max(0, relevance[id])) : null);
  const add = (u) => {
    if (!pin.has(u.id)) out.push(u);
  };
  const labelOf = (b) => b.text.length > 70 ? `${b.text.slice(0, 67)}...` : b.text;

  for (const s of doc.sections) {
    s.items.forEach((it, idx) => {
      switch (s.key) {
        case "experience":
          // idx is recency: the list is newest first.
          it.bullets.forEach((b, i) => {
            if (i === 0) return; // an entry always keeps its first bullet
            const r = rel(b.id);
            add({
              id: b.id,
              kind: "bullet",
              label: labelOf(b),
              parent: it.id,
              cost: r === null ? i * 10 + idx * 6 : (1 - r) * 60 + i * 3 + idx * 2,
            });
          });
          break;
        case "projects": {
          const r = rel(it.id);
          add({ id: it.id, kind: "project", label: it.name || "Project", cost: r === null ? 38 + idx * 8 : (1 - r) * 60 + 20 });
          it.bullets.forEach((b, i) => {
            if (i === 0) return;
            add({ id: b.id, kind: "bullet", label: labelOf(b), parent: it.id, cost: 30 + i * 10 + idx * 4 });
          });
          break;
        }
        case "certifications":
          add({ id: it.id, kind: "cert", label: it.title, cost: 50 + idx * 2 });
          break;
        case "awards":
          add({ id: it.id, kind: "award", label: it.title, cost: 55 + idx * 2 });
          break;
        default:
          break; // education and skills are never trimmed
      }
    });
  }
  // The summary is a last resort: a CV with no summary reads fine, one with no
  // proof does not, so every bullet above it goes first.
  if (doc.summary) add({ id: "summary", kind: "summary", label: "Summary", cost: 4 });

  // Highest cost goes first. Stable for equal costs: later in the document first.
  return out
    .map((u, i) => ({ u, i }))
    .sort((a, b) => b.u.cost - a.u.cost || b.i - a.i)
    .map(({ u }) => u);
}

/**
 * @typedef {{ level: number, dropCount: number }} FitState
 * @typedef {{
 *   fits: boolean,
 *   level: number,
 *   dropCount: number,
 *   height: number,
 *   capacity: number,
 *   fill: number,
 *   measurements: number,
 * }} FitResult
 */

/**
 * Find the most comfortable (level, drops) that fits.
 *
 * @param {{
 *   measure: (state: FitState) => number | Promise<number>,
 *   capacityAt: (level: number) => number,
 *   dropCount: number,
 *   levelCount?: number,
 *   maxPages?: number,
 *   safety?: number,
 *   allowDrops?: boolean,
 * }} p `measure` returns the content height in px for a state; `capacityAt`
 *   the height of one page's content area at a level.
 * @returns {Promise<FitResult>}
 */
export async function fit({
  measure,
  capacityAt,
  dropCount,
  levelCount = LEVELS.length,
  maxPages = 1,
  safety = DEFAULT_SAFETY,
  allowDrops = true,
}) {
  const last = levelCount - 1;
  let measurements = 0;
  const cache = new Map();
  const heightOf = async (level, drops) => {
    const key = `${level}:${drops}`;
    if (!cache.has(key)) {
      measurements++;
      cache.set(key, await measure({ level, dropCount: drops }));
    }
    return cache.get(key);
  };
  const budget = (level) => (maxPages > 0 ? maxPages * capacityAt(level) * safety : Infinity);
  const fitsAt = async (level, drops) => (await heightOf(level, drops)) <= budget(level);

  const result = async (level, drops, fits) => {
    const height = await heightOf(level, drops);
    const cap = capacityAt(level);
    return {
      fits,
      level,
      dropCount: drops,
      height,
      capacity: cap,
      fill: maxPages > 0 ? height / (maxPages * cap) : 0,
      measurements,
    };
  };

  /** Smallest level in [0, last] that fits with `drops` hidden, or -1. */
  const comfortableLevel = async (drops) => {
    if (!(await fitsAt(last, drops))) return -1;
    let lo = 0;
    let hi = last;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (await fitsAt(mid, drops)) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  };

  if (maxPages <= 0) return result(0, 0, true);

  const natural = await comfortableLevel(0);
  if (natural >= 0) return result(natural, 0, true);
  if (!allowDrops || dropCount === 0) return result(last, 0, false);

  // Even everything removable cannot fit: report the best effort honestly.
  if (!(await fitsAt(last, dropCount))) return result(last, dropCount, false);

  // Fewest drops that fit at the tightest level, then relax density with them.
  let lo = 1;
  let hi = dropCount;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (await fitsAt(last, mid)) hi = mid;
    else lo = mid + 1;
  }
  const level = await comfortableLevel(lo);
  return result(level, lo, true);
}

/**
 * Run the engine against a document. `measure(html)` must return the content
 * height in px of the rendered page, laid out the way it will print.
 *
 * @param {{
 *   doc: ReturnType<typeof import("./cv-render.mjs").composeDoc>,
 *   maxPages: number,
 *   measure: (render: { level: number, hidden: string[] }) => number | Promise<number>,
 *   pinned?: string[],
 *   relevance?: Record<string, number>,
 *   safety?: number,
 *   allowDrops?: boolean,
 * }} p
 */
export async function fitDocument({ doc, maxPages, measure, pinned, relevance, safety, allowDrops = true }) {
  const plan = planDrops(doc, { pinned, relevance });
  const hiddenFor = (n) => plan.slice(0, n).map((u) => u.id);
  const res = await fit({
    measure: ({ level, dropCount }) => measure({ level, hidden: hiddenFor(dropCount) }),
    capacityAt: (level) => pageCapacityPx(doc.paper, level),
    dropCount: plan.length,
    maxPages,
    safety,
    allowDrops,
  });

  const dropped = plan.slice(0, res.dropCount);
  const droppedIds = new Set(dropped.map((u) => u.id));
  return {
    ...res,
    hidden: dropped.map((u) => u.id),
    // A bullet that went because its whole entry went is not worth listing.
    dropped: dropped.filter((u) => !u.parent || !droppedIds.has(u.parent)).map(({ id, kind, label }) => ({ id, kind, label })),
  };
}
