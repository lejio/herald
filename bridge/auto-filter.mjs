/**
 * Auto-filter evaluated inbox jobs by score.
 * Below 3 → skip. Above 3.9 → Filtered (ready). The middle band stays in inbox.
 */

import { isCompanyBlacklisted } from "./companies.mjs";
import { listInboxJobs, logActivity, setJobStatus } from "./db.mjs";
import { MAYBE_MIN } from "./score-action.mjs";

export const SKIP_BELOW = MAYBE_MIN;
export const FILTER_ABOVE = 3.9;

/** @type {{
 *   startedAt: string,
 *   total: number,
 *   done: number,
 *   movedReady: number,
 *   movedSkip: number,
 *   left: number,
 *   current?: string,
 *   scope: "selected" | "all",
 * } | null} */
let autoFilterProgress = null;

export function getAutoFilterProgress() {
  return autoFilterProgress;
}

function jobLabel(job) {
  return [job.role, job.company].filter(Boolean).join(" · ") || job.url || "job";
}

function evaluatedScore(job) {
  if (!job?.evaluationId) return null;
  if (typeof job.score !== "number" || !Number.isFinite(job.score)) return null;
  return job.score;
}

function inboxTabJobs() {
  // Inbox tab folds leftover Evaluate-stage jobs into the same list.
  return listInboxJobs({ status: "inbox" }).filter((job) => evaluatedScore(job) != null);
}

function scoreJob(job) {
  const blacklistedAs = isCompanyBlacklisted(job.company);
  const raw = evaluatedScore(job);
  const score =
    raw == null ? 0 : Math.max(0, Math.min(5, Math.round(raw * 10) / 10));

  if (blacklistedAs) {
    return {
      jobId: job.id,
      company: job.company,
      role: job.role,
      url: job.url,
      score,
      verdict: "FAIL",
      suggest: "skip",
      reasons: [`company blacklisted: ${blacklistedAs}`],
    };
  }

  if (score < SKIP_BELOW) {
    return {
      jobId: job.id,
      company: job.company,
      role: job.role,
      url: job.url,
      score,
      verdict: "FAIL",
      suggest: "skip",
      reasons: [`evaluation score ${raw}`],
    };
  }

  if (score > FILTER_ABOVE) {
    return {
      jobId: job.id,
      company: job.company,
      role: job.role,
      url: job.url,
      score,
      verdict: "FILTERED",
      suggest: "ready",
      reasons: [`evaluation score ${raw}`],
    };
  }

  return {
    jobId: job.id,
    company: job.company,
    role: job.role,
    url: job.url,
    score,
    verdict: "HOLD",
    suggest: "leave",
    reasons: [`evaluation score ${raw}`],
  };
}

/**
 * @param {{ urls?: string[], limit?: number, apply?: boolean, onLine?: Function }} input
 *   apply=true moves skip/ready; HOLD stays in inbox
 *   limit is optional; omitted means every matching evaluated inbox job
 */
export async function autoFilterInbox(input = {}) {
  let jobs = inboxTabJobs();
  const scope = input.urls?.length ? "selected" : "all";
  if (input.urls?.length) {
    const set = new Set(input.urls);
    jobs = jobs.filter((j) => set.has(j.url));
  }
  const requestedLimit = Number(input.limit);
  if (Number.isFinite(requestedLimit) && requestedLimit > 0) {
    jobs = jobs.slice(0, requestedLimit);
  }

  input.onLine?.("stdout", `Auto-filtering ${jobs.length} evaluated inbox job(s)…`);
  const results = jobs.map((j) => scoreJob(j));
  results.sort((a, b) => b.score - a.score);

  const byId = new Map(jobs.map((j) => [j.id, j]));
  let movedReady = 0;
  let movedSkip = 0;
  let left = 0;

  autoFilterProgress = {
    startedAt: new Date().toISOString(),
    total: results.length,
    done: 0,
    movedReady: 0,
    movedSkip: 0,
    left: 0,
    scope,
  };

  try {
    if (input.apply) {
      for (const r of results) {
        const job = byId.get(r.jobId);
        const label = job ? jobLabel(job) : r.url || String(r.jobId);
        autoFilterProgress.current = label;
        const dest =
          r.suggest === "skip" ? "skip" : r.suggest === "ready" ? "ready" : "leave";
        input.onLine?.(
          "stdout",
          `${label}: ${r.verdict} ${r.score}/5 → ${dest}`,
        );

        if (r.jobId && dest !== "leave") {
          await setJobStatus(r.jobId, dest, {
            note: `auto-filter ${r.score}/5 ${r.verdict}`,
            silent: true,
          });
          if (dest === "skip") movedSkip += 1;
          else movedReady += 1;
        } else {
          left += 1;
        }

        autoFilterProgress.done += 1;
        autoFilterProgress.movedReady = movedReady;
        autoFilterProgress.movedSkip = movedSkip;
        autoFilterProgress.left = left;
      }
    } else {
      for (const r of results) {
        const job = byId.get(r.jobId);
        const label = job ? jobLabel(job) : r.url || String(r.jobId);
        autoFilterProgress.current = label;
        if (r.suggest === "skip") movedSkip += 1;
        else if (r.suggest === "ready") movedReady += 1;
        else left += 1;
        autoFilterProgress.done += 1;
        autoFilterProgress.movedReady = movedReady;
        autoFilterProgress.movedSkip = movedSkip;
        autoFilterProgress.left = left;
        input.onLine?.(
          "stdout",
          `${label}: ${r.verdict} ${r.score}/5 (dry-run)`,
        );
      }
    }

    input.onLine?.(
      "stdout",
      `Auto-filter done — skip: ${results.filter((r) => r.suggest === "skip").length}, filtered: ${results.filter((r) => r.suggest === "ready").length}, hold: ${results.filter((r) => r.suggest === "leave").length}`,
    );

    const total = results.length;
    const message = total
      ? `Auto-filtered ${total}: ${movedSkip} → skip, ${movedReady} → filtered, ${left} left in inbox`
      : "Auto-filter ran with no evaluated inbox jobs";
    logActivity({
      kind: "auto_filter_run",
      message,
      details: {
        total,
        movedReady,
        movedSkip,
        left,
        skipBelow: SKIP_BELOW,
        filterAbove: FILTER_ABOVE,
        scope,
        apply: input.apply === true,
      },
    });

    return {
      results,
      movedReady,
      movedSkip,
      left,
      skipBelow: SKIP_BELOW,
      filterAbove: FILTER_ABOVE,
    };
  } finally {
    autoFilterProgress = null;
  }
}
