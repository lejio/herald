import { ensureDataLayout } from "./paths.mjs";
import {
  listInboxJobs,
  updateInboxJob,
  clearInbox,
  upsertInboxJobs,
  setJobStatus,
  logActivity,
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

let verifyInFlight = false;

/**
 * Live progress of the in-flight verification, or null when idle.
 * @type {null | {
 *   startedAt: string,
 *   scope: 'all' | 'selected',
 *   total: number,
 *   checked: number,
 *   active: number,
 *   expired: number,
 *   uncertain: number,
 *   skipped: number,
 *   current: { company?: string, title?: string, url: string } | null,
 * }}
 */
let verifyProgress = null;

export function isVerifyRunning() {
  return verifyInFlight;
}

/** Snapshot of the running verification's progress (null when idle). */
export function getVerifyProgress() {
  return verifyProgress
    ? { ...verifyProgress, current: verifyProgress.current && { ...verifyProgress.current } }
    : null;
}

/**
 * Check whether pending inbox jobs are still available. Jobs found expired are
 * moved to `skip`; active and uncertain jobs are left untouched.
 *
 * @param {{
 *   urls?: string[],
 *   verifier?: (offers: Array<{url: string, company?: string, title?: string}>, opts?: object) => Promise<Array<{url: string, result: string, reason?: string}>>,
 *   onLog?: (stream: string, line: string) => void,
 * }} [opts]
 */
export async function verifyInboxJobs({ urls, verifier, onLog } = {}) {
  if (verifyInFlight) {
    const err = new Error("A verification is already running");
    err.code = "VERIFY_BUSY";
    throw err;
  }
  if (!verifier) {
    // The Obscura session is shared; an open apply panel holds it.
    const { hasActiveApplySession } = await import("./apply-session.mjs");
    if (hasActiveApplySession()) {
      const err = new Error(
        "An application is open in the apply panel. Close it before verifying.",
      );
      err.code = "VERIFY_BUSY";
      throw err;
    }
  }
  verifyInFlight = true;
  try {
    await ensureDataLayout();
    const wanted = Array.isArray(urls) && urls.length ? new Set(urls) : null;
    const jobs = listInboxJobs({ status: "inbox" }).filter(
      (j) => !wanted || wanted.has(j.url),
    );

    const run =
      verifier ||
      (await import("./obscura-liveness.mjs")).verifyOffers;
    verifyProgress = {
      startedAt: new Date().toISOString(),
      scope: wanted ? "selected" : "all",
      total: jobs.length,
      checked: 0,
      active: 0,
      expired: 0,
      uncertain: 0,
      skipped: 0,
      current: null,
    };
    const onStart = ({ offer }) => {
      if (!verifyProgress) return;
      verifyProgress.current = {
        url: offer.url,
        company: offer.company,
        title: offer.title,
      };
    };
    const onProgress = ({ verdict }) => {
      if (!verifyProgress) return;
      const result = verdict?.result;
      const key =
        result === "active" || result === "expired" || result === "skipped"
          ? result
          : "uncertain";
      verifyProgress.checked += 1;
      verifyProgress[key] += 1;
      verifyProgress.current = null;
    };
    const verdicts = jobs.length
      ? await run(
          jobs.map((j) => ({ url: j.url, company: j.company, title: j.role })),
          { onLog, onStart, onProgress },
        )
      : [];
    const byUrl = new Map(verdicts.map((v) => [v.url, v]));

    const results = [];
    const counts = { active: 0, expired: 0, uncertain: 0, skipped: 0 };
    for (const job of jobs) {
      const v = byUrl.get(job.url) || {
        url: job.url,
        result: "uncertain",
        reason: "no verdict",
      };
      const result = v.result in counts ? v.result : "uncertain";
      counts[result] += 1;
      if (result === "expired") {
        const reason = v.reason ? `: ${v.reason}` : "";
        await setJobStatus(job.id, "skip", {
          note: `expired${reason}`,
          silent: true,
        });
        logActivity({
          kind: "job_expired",
          message: `No longer available — moved to Skip${reason}`,
          jobId: job.id,
          url: job.url,
          company: job.company,
          title: job.role,
          details: { reason: v.reason },
        });
      }
      results.push({
        url: job.url,
        id: job.id,
        company: job.company,
        role: job.role,
        result,
        reason: v.reason,
      });
    }

    const checked = jobs.length;
    const parts = [
      `${counts.active} active`,
      `${counts.expired} expired`,
      `${counts.uncertain} uncertain`,
    ];
    if (counts.skipped) parts.push(`${counts.skipped} skipped`);
    logActivity({
      kind: "verify_run",
      message: checked
        ? `Checked ${checked}: ${parts.join(", ")}`
        : "Verify ran with no pending jobs",
      details: { ...counts, checked, scope: wanted ? "selected" : "all" },
    });

    return { checked, ...counts, results };
  } finally {
    verifyInFlight = false;
    verifyProgress = null;
  }
}

export { clearInbox, upsertInboxJobs };
