import { ensureDataLayout } from "./paths.mjs";
import {
  listInboxJobs,
  updateInboxJob,
  clearInbox,
  upsertInboxJobs,
} from "./db.mjs";

const LABELED_SEGMENT = /^(posted|trust|yrs|note|rank):\s(.*)$/i;
const ROW_TARGET = /^(?:https?:\/\/|local:\S)/i;

export function splitLines(text) {
  return text.split(/\r?\n/);
}

/** @param {string} md */
export function parseInbox(md) {
  const jobs = [];
  let lineNo = 0;
  for (const line of splitLines(md)) {
    lineNo += 1;
    const m = line.match(/^\s*-\s*\[([ xX])\]\s*(.+)$/);
    if (!m) continue;
    const all = m[2].split("|").map((s) => s.trim());
    const urlIndex = all.findIndex((seg) => ROW_TARGET.test(seg));
    if (urlIndex < 0) continue;
    const labels = new Map();
    const positional = [];
    for (let i = urlIndex + 1; i < all.length; i++) {
      const seg = all[i];
      const lm = i >= urlIndex + 3 ? seg.match(LABELED_SEGMENT) : null;
      if (lm) labels.set(lm[1].toLowerCase(), lm[2].trim());
      else positional.push(seg);
    }
    const posted = labels.get("posted");
    jobs.push({
      line: lineNo,
      done: m[1].toLowerCase() === "x",
      url: all[urlIndex],
      company: positional[0] ?? "",
      role: positional[1] ?? "",
      location: positional[2] || undefined,
      compensation: positional[3] || undefined,
      postedAt:
        posted && /^\d{4}-\d{2}-\d{2}$/.test(posted) ? posted : undefined,
      note: labels.get("note"),
      labels: Object.fromEntries(labels),
    });
  }
  return jobs;
}

export async function listInbox({ includeDone = false } = {}) {
  await ensureDataLayout();
  return listInboxJobs({ includeDone });
}

/**
 * Mark a job done by URL (first pending match), or remove the row.
 * @param {{ url: string, action: 'done' | 'remove' | 'clear' }} opts
 */
export async function updateInboxItem({ url, action }) {
  await ensureDataLayout();
  if (action === "clear") return clearInbox();
  return updateInboxJob({ url, action });
}

export { clearInbox, upsertInboxJobs };
