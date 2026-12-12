/**
 * Re-export Career Ops score→action table from CAREER_OPS_CODE_ROOT.
 * Falls back to a local copy of the band table if the upstream file is missing.
 */

import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { existsSync } from "node:fs";
import { codeRoot } from "./paths.mjs";

const SCORE_MIN = 0;
const SCORE_MAX = 5;

const SCORE_BANDS = Object.freeze([
  Object.freeze({ id: "strong_apply", label: "Strong apply", min: 4.5, decision: "Apply" }),
  Object.freeze({ id: "apply", label: "Apply", min: 4.0, decision: "Apply" }),
  Object.freeze({ id: "maybe", label: "Maybe", min: 3.0, decision: "Consider" }),
  Object.freeze({ id: "skip", label: "Skip", min: SCORE_MIN, decision: "Skip" }),
]);

const TRIAGE_PASS_MIN = 3.5;
const MAYBE_MIN = 3.0;
const PDF_GATE_DEFAULT = MAYBE_MIN;

function finiteScore(score) {
  if (typeof score !== "number" || !Number.isFinite(score)) return null;
  return score;
}

function localBandForScore(score) {
  const n = finiteScore(score);
  if (n === null || n < SCORE_MIN || n > SCORE_MAX) return null;
  for (const band of SCORE_BANDS) {
    if (n >= band.min) return band;
  }
  return null;
}

function localRecommendationFor(score, { hardStop = false, suspicious = false } = {}) {
  const band = localBandForScore(score);
  if (!band) return null;
  if (hardStop) return "Skip";
  if (suspicious) return "Research first";
  return band.decision;
}

function localTriageVerdict(score, passMin = TRIAGE_PASS_MIN) {
  const n = finiteScore(score);
  if (n === null || n < SCORE_MIN || n > SCORE_MAX) return null;
  const line = Number.isFinite(Number(passMin)) ? Number(passMin) : TRIAGE_PASS_MIN;
  if (n >= line) return "PASS";
  if (n >= MAYBE_MIN) return "MARGINAL";
  return "FAIL";
}

function localPdfGateAllows(score, threshold = PDF_GATE_DEFAULT) {
  const n = finiteScore(score);
  const line = Number(threshold === null || threshold === "" ? PDF_GATE_DEFAULT : threshold);
  if (n === null || !Number.isFinite(line)) return false;
  return n >= line;
}

const LOCAL = {
  SCORE_MIN,
  SCORE_MAX,
  SCORE_BANDS,
  TRIAGE_PASS_MIN,
  MAYBE_MIN,
  APPLY_MIN: 4.0,
  STRONG_APPLY_MIN: 4.5,
  PDF_GATE_DEFAULT,
  bandForScore: localBandForScore,
  recommendationFor: localRecommendationFor,
  triageVerdict: localTriageVerdict,
  pdfGateAllows: localPdfGateAllows,
};

let cached = null;

export async function loadScoreAction() {
  if (cached) return cached;
  const upstream = join(codeRoot(), "lib", "score-action.mjs");
  if (existsSync(upstream)) {
    try {
      cached = await import(pathToFileURL(upstream).href);
      return cached;
    } catch {
      /* fall through */
    }
  }
  cached = LOCAL;
  return cached;
}

export {
  SCORE_MIN,
  SCORE_MAX,
  SCORE_BANDS,
  TRIAGE_PASS_MIN,
  MAYBE_MIN,
  PDF_GATE_DEFAULT,
  localBandForScore as bandForScore,
  localRecommendationFor as recommendationFor,
  localTriageVerdict as triageVerdict,
  localPdfGateAllows as pdfGateAllows,
};
