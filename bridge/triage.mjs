/**
 * Cheap inbox triage / prescore before full A–H evaluation.
 * Uses preferences + optional light heuristics — no full oferta report.
 */

import { getDb, listInboxJobs, setJobStatus } from "./db.mjs";
import { triageVerdict, TRIAGE_PASS_MIN } from "./score-action.mjs";

function loadPrefs() {
  try {
    const row = getDb()
      .prepare(`SELECT value_json FROM settings WHERE key = ?`)
      .get("scan_filters");
    if (!row?.value_json) return {};
    return JSON.parse(row.value_json) || {};
  } catch {
    return {};
  }
}

function scoreJob(job, prefs) {
  let score = 3.2; // neutral baseline inside Maybe
  const role = String(job.role || "").toLowerCase();
  const loc = String(job.location || "").toLowerCase();
  const company = String(job.company || "").toLowerCase();

  const must = Array.isArray(prefs.titlesMustMatch) ? prefs.titlesMustMatch : [];
  const exclude = Array.isArray(prefs.titlesMustExclude) ? prefs.titlesMustExclude : [];
  const allowLoc = Array.isArray(prefs.locationsAllow) ? prefs.locationsAllow : [];
  const blockLoc = Array.isArray(prefs.locationsBlock) ? prefs.locationsBlock : [];

  if (must.length) {
    const hit = must.some((t) => role.includes(String(t).toLowerCase()));
    score += hit ? 0.8 : -0.9;
  }
  if (exclude.some((t) => role.includes(String(t).toLowerCase()))) {
    score -= 1.5;
  }
  if (blockLoc.some((t) => loc.includes(String(t).toLowerCase()))) {
    score -= 1.2;
  }
  if (allowLoc.length) {
    const hit = allowLoc.some((t) => loc.includes(String(t).toLowerCase()) || loc.includes("remote"));
    score += hit ? 0.4 : -0.3;
  }

  // Slight bump for already-scored evaluations.
  if (job.evaluationId && typeof job.score === "number") {
    score = job.score;
  }

  // Clamp
  score = Math.max(0, Math.min(5, Math.round(score * 10) / 10));

  const verdict = triageVerdict(score) || "MARGINAL";
  let suggest = "evaluate";
  if (verdict === "FAIL") suggest = "skip";
  else if (verdict === "PASS") suggest = "evaluate";
  else suggest = "evaluate"; // MARGINAL still goes to evaluate for human call

  return {
    jobId: job.id,
    company: job.company,
    role: job.role,
    url: job.url,
    score,
    verdict,
    suggest,
    reasons: [
      must.length ? `title prefs: ${must.slice(0, 3).join(", ")}` : null,
      company ? `company: ${job.company}` : null,
      loc ? `location: ${job.location}` : null,
    ].filter(Boolean),
  };
}

/**
 * @param {{ urls?: string[], limit?: number, apply?: boolean, onLine?: Function }} input
 *   apply=true moves PASS→evaluate and FAIL→skip
 */
export async function triageInbox(input = {}) {
  const prefs = loadPrefs();
  let jobs = listInboxJobs({ includeDone: false }).filter(
    (j) => (j.status ?? "inbox") === "inbox",
  );
  if (input.urls?.length) {
    const set = new Set(input.urls);
    jobs = jobs.filter((j) => set.has(j.url));
  }
  const limit = Math.min(Number(input.limit) || 50, 200);
  jobs = jobs.slice(0, limit);

  input.onLine?.("stdout", `Triaging ${jobs.length} inbox job(s)…`);
  const results = jobs.map((j) => scoreJob(j, prefs));
  results.sort((a, b) => b.score - a.score);

  let movedEvaluate = 0;
  let movedSkip = 0;
  if (input.apply) {
    for (const r of results) {
      if (!r.jobId) continue;
      if (r.suggest === "evaluate" && r.verdict === "PASS") {
        await setJobStatus(r.jobId, "evaluate", {
          note: `triage ${r.score}/5 ${r.verdict}`,
          silent: true,
        });
        movedEvaluate += 1;
      } else if (r.suggest === "skip" && r.verdict === "FAIL") {
        await setJobStatus(r.jobId, "skip", {
          note: `triage ${r.score}/5 ${r.verdict}`,
          silent: true,
        });
        movedSkip += 1;
      }
    }
  }

  input.onLine?.(
    "stdout",
    `Triage done — PASS≥${TRIAGE_PASS_MIN}: ${results.filter((r) => r.verdict === "PASS").length}, MARGINAL: ${results.filter((r) => r.verdict === "MARGINAL").length}, FAIL: ${results.filter((r) => r.verdict === "FAIL").length}`,
  );

  return {
    results,
    movedEvaluate,
    movedSkip,
    passMin: TRIAGE_PASS_MIN,
  };
}
