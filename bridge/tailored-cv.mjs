/**
 * Fact-gated tailored CV from an evaluation report + master CV.
 * Hybrid: derive relevance + optional summary from the report / LLM,
 * render with PX PDF stack, hard-fail on fact verification.
 */

import { spawn } from "node:child_process";
import { getDb, listInboxJobs } from "./db.mjs";
import { getEvaluation, getEvaluationForJob } from "./evaluate.mjs";
import { readMaster, isMasterEmpty, seedMasterFromProfile } from "./cv-master.mjs";
import { getProfile } from "./profile.mjs";
import { saveGeneratedCv } from "./cv-build.mjs";
import { defaultRecipe } from "./cv-recipe.mjs";
import { verifyCvFacts, masterToPlainText } from "./cv-facts.mjs";
import { pdfGateAllows } from "./score-action.mjs";
import { codeRoot, dataRoot } from "./paths.mjs";
import { capabilitiesFor } from "./worker-capabilities.mjs";
import { fenceCodexArgs } from "./cli-fencing.mjs";
import { updateCv, readCv } from "./cvs.mjs";
import {
  exportCareerOpsUserLayer,
  exportSummaryLine,
} from "./career-ops-export.mjs";

function nowIso() {
  return new Date().toISOString();
}

function ensureJobColumns(db) {
  const cols = db.prepare(`PRAGMA table_info(inbox_jobs)`).all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has("tailored_cv_id")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN tailored_cv_id TEXT`);
  }
  if (!names.has("cover_md")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN cover_md TEXT`);
  }
}

/** Keyword relevance from report + JD text against master unit labels. */
function relevanceFromReport(master, reportMd) {
  const hay = String(reportMd || "").toLowerCase();
  const relevance = {};
  const scoreText = (id, text) => {
    const tokens = String(text || "")
      .toLowerCase()
      .split(/[^a-z0-9+#.]/)
      .filter((t) => t.length > 3);
    if (!tokens.length) return;
    let hits = 0;
    for (const t of tokens.slice(0, 40)) {
      if (hay.includes(t)) hits += 1;
    }
    relevance[id] = Math.min(1, hits / Math.min(12, tokens.length));
  };

  for (const exp of master.experience || []) {
    scoreText(exp.id, [exp.title, exp.company, ...(exp.bullets || []).map((b) => b.text || b)].join(" "));
    for (const b of exp.bullets || []) {
      if (b.id) scoreText(b.id, b.text || b);
    }
  }
  for (const p of master.projects || []) {
    scoreText(p.id, [p.name, p.summary, ...(p.bullets || []).map((b) => b.text || b)].join(" "));
  }
  for (const s of master.skills || []) {
    if (s.id) scoreText(s.id, [s.name, ...(s.items || [])].join(" "));
  }
  return relevance;
}

function extractSummaryFromReport(reportMd) {
  const m =
    String(reportMd || "").match(
      /##\s*E\)[^\n]*\n+([\s\S]*?)(?=\n##\s*[A-H]\)|\n##\s*Machine Summary|$)/i,
    ) ||
    String(reportMd || "").match(
      /personalization plan[^\n]*\n+([\s\S]*?)(?=\n##|$)/i,
    );
  if (!m) return null;
  const para = m[1]
    .split(/\n+/)
    .map((l) => l.replace(/^[-*•]\s*/, "").trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("|"))
    .slice(0, 3)
    .join(" ");
  return para.slice(0, 600) || null;
}

async function maybeLlmSummary({ master, reportMd, job, provider, onLine }) {
  const existing = extractSummaryFromReport(reportMd);
  // Prefer report-derived plan when present; only call LLM when missing.
  if (existing) return existing;

  const masterText = masterToPlainText(master).slice(0, 8000);
  const prompt = `Rewrite a 2-3 sentence professional CV summary tailored to this role. Use ONLY facts present in the MASTER CV text. Do not invent metrics, employers, or titles. Return ONLY the summary paragraph.

ROLE: ${job?.role || ""} at ${job?.company || ""}

EVALUATION EXCERPT:
${String(reportMd || "").slice(0, 4000)}

MASTER CV:
${masterText}`;

  if (provider === "codex") {
    const caps = capabilitiesFor("pdf");
    const args = fenceCodexArgs(["exec", prompt], caps);
    onLine?.("stdout", "Codex: drafting tailored summary…");
    const result = await new Promise((resolve, reject) => {
      const child = spawn("codex", args, {
        cwd: codeRoot(),
        env: { ...process.env, CAREER_OPS_ROOT: dataRoot() },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (c) => {
        stdout += c.toString("utf8");
      });
      child.stderr.on("data", (c) => {
        stderr += c.toString("utf8");
      });
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, stdout, stderr }));
    });
    return (result.stdout || "").trim().split(/\n\n/)[0]?.slice(0, 600) || null;
  }

  // Without Codex, keep master summary (no API key path required).
  return master.summary || null;
}

/**
 * @param {{ jobId: number, evaluationId?: number, provider?: string, force?: boolean, onLine?: Function }} input
 */
export async function generateTailoredCv(input = {}) {
  const jobId = Number(input.jobId);
  if (!jobId) throw Object.assign(new Error("jobId required"), { status: 400 });

  const job = listInboxJobs({ includeDone: true }).find((j) => j.id === jobId);
  if (!job) throw Object.assign(new Error("Job not found"), { status: 404 });

  const evaluation = input.evaluationId
    ? getEvaluation(input.evaluationId)
    : getEvaluationForJob(jobId);
  if (!evaluation?.reportMd) {
    throw Object.assign(new Error("Evaluate this job before generating a tailored CV"), {
      status: 400,
      code: "NO_EVALUATION",
    });
  }

  if (!input.force && evaluation.score != null && !pdfGateAllows(evaluation.score)) {
    throw Object.assign(
      new Error(
        `Score ${evaluation.score}/5 is below the PDF gate — raise the score or pass force: true`,
      ),
      { status: 400, code: "PDF_GATE" },
    );
  }

  const profile = getProfile();
  const stored = await readMaster();
  const master = stored.exists ? stored.master : seedMasterFromProfile(profile);
  if (isMasterEmpty(master)) {
    throw Object.assign(
      new Error("Add experience to your master CV before generating a tailored CV"),
      { status: 400, code: "EMPTY_MASTER" },
    );
  }
  const exported = await exportCareerOpsUserLayer({ master, profile });
  input.onLine?.("stdout", exportSummaryLine(exported));
  input.onLine?.("stdout", "Building tailored CV from evaluation + master…");

  const summary = await maybeLlmSummary({
    master,
    reportMd: evaluation.reportMd,
    job,
    provider: input.provider,
    onLine: input.onLine,
  });

  const facts = verifyCvFacts({ summary, bullets: [] }, master);
  if (!facts.ok) {
    const err = new Error(
      `Fact gate failed — metrics not found in master CV: ${facts.violations.join(", ")}`,
    );
    err.status = 400;
    err.code = "FACT_GATE";
    err.violations = facts.violations;
    throw err;
  }

  const relevance = relevanceFromReport(master, evaluation.reportMd);
  // Hide clearly irrelevant bullets/projects (keep anything unscored or ≥0.15).
  const hidden = Object.entries(relevance)
    .filter(([, score]) => score < 0.15)
    .map(([id]) => id)
    .slice(0, 200);

  const label = `${job.company} — ${job.role}`.slice(0, 80);
  const recipe = {
    ...defaultRecipe(profile),
    summaryMode: summary ? "custom" : "master",
    summaryText: summary || "",
    hidden,
  };

  const { cv, report } = await saveGeneratedCv({
    profile,
    master,
    recipe,
    label,
    favourite: true,
    makeDefault: false,
  });

  const db = getDb();
  ensureJobColumns(db);
  db.prepare(
    `UPDATE inbox_jobs SET tailored_cv_id = ?, updated_at = ? WHERE id = ?`,
  ).run(cv.id, nowIso(), jobId);

  try {
    const existing = await readCv(cv.id);
    if (existing) {
      await updateCv(cv.id, {
        origin: {
          ...(existing.origin || {}),
          type: "tailored",
          jobId,
          evaluationId: evaluation.id,
          company: job.company,
          role: job.role,
          fitReport: report,
          relevance,
        },
      });
    }
  } catch {
    /* non-fatal */
  }

  input.onLine?.("stdout", `Saved tailored CV ${cv.id}`);
  return { cv, evaluationId: evaluation.id, jobId, report, summary };
}

export function getJobTailoredCvId(jobId) {
  const db = getDb();
  ensureJobColumns(db);
  const row = db
    .prepare(`SELECT tailored_cv_id FROM inbox_jobs WHERE id = ?`)
    .get(jobId);
  return row?.tailored_cv_id || null;
}
