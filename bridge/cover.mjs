/**
 * Draft a cover letter from an evaluation report. Never sends.
 */

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getDb, listInboxJobs } from "./db.mjs";
import { getEvaluation, getEvaluationForJob } from "./evaluate.mjs";
import { getProfile } from "./profile.mjs";
import { codeRoot, dataRoot } from "./paths.mjs";
import { capabilitiesFor } from "./worker-capabilities.mjs";
import { fenceCodexArgs } from "./cli-fencing.mjs";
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
  if (!names.has("cover_md")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN cover_md TEXT`);
  }
  if (!names.has("tailored_cv_id")) {
    db.exec(`ALTER TABLE inbox_jobs ADD COLUMN tailored_cv_id TEXT`);
  }
}

function fallbackCover({ job, profile, evaluation }) {
  const name = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ") || "Applicant";
  const score = evaluation.score != null ? `${evaluation.score}/5` : "n/a";
  const strengths =
    evaluation.summary?.strengths?.slice(0, 3).map((s) => `- ${s}`).join("\n") ||
    `- Strong match signals from evaluation (${score})`;
  return `# Cover letter — ${job.company} / ${job.role}

Dear Hiring Team,

I am writing to apply for the **${job.role}** role at **${job.company}**.

${evaluation.verdict || evaluation.action || "I believe my background is a strong fit for this position."}

## Why I'm a fit
${strengths}

I would welcome the chance to discuss how I can contribute.

Sincerely,  
${name}

---
_Draft only — review before sending. Score: ${score}._
`;
}

async function codexCover({ job, evaluation, profile, onLine }) {
  const coverMode = join(codeRoot(), "modes", "cover.md");
  const parts = [];
  parts.push(
    "Draft a concise, professional cover letter (markdown). Do NOT send email or submit anything. Use only facts from the evaluation and profile. Return ONLY the letter markdown.",
  );
  if (existsSync(coverMode)) {
    parts.push("\n--- modes/cover.md ---\n");
    parts.push(await readFile(coverMode, "utf8"));
  }
  parts.push(`\nPROFILE: ${[profile?.firstName, profile?.lastName].filter(Boolean).join(" ")}`);
  parts.push(`ROLE: ${job.role} at ${job.company}`);
  parts.push(`URL: ${job.url || ""}`);
  parts.push(`\nEVALUATION:\n${String(evaluation.reportMd || "").slice(0, 6000)}`);

  const caps = capabilitiesFor("cover");
  const args = fenceCodexArgs(["exec", parts.join("\n")], caps);
  onLine?.("stdout", "Codex: drafting cover letter…");
  const result = await new Promise((resolve, reject) => {
    const child = spawn("codex", args, {
      cwd: codeRoot(),
      env: { ...process.env, CAREER_OPS_ROOT: dataRoot() },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    child.stdout.on("data", (c) => {
      stdout += c.toString("utf8");
    });
    child.stderr.on("data", (c) => {
      for (const line of c.toString("utf8").split(/\r?\n/).filter(Boolean)) {
        onLine?.("stderr", line);
      }
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout }));
  });
  const text = (result.stdout || "").trim();
  return text || null;
}

/**
 * @param {{ jobId: number, evaluationId?: number, provider?: string, onLine?: Function }} input
 */
export async function draftCoverLetter(input = {}) {
  const jobId = Number(input.jobId);
  if (!jobId) throw Object.assign(new Error("jobId required"), { status: 400 });

  const job = listInboxJobs({ includeDone: true }).find((j) => j.id === jobId);
  if (!job) throw Object.assign(new Error("Job not found"), { status: 404 });

  const evaluation = input.evaluationId
    ? getEvaluation(input.evaluationId)
    : getEvaluationForJob(jobId);
  if (!evaluation) {
    throw Object.assign(new Error("Evaluate this job before drafting a cover letter"), {
      status: 400,
      code: "NO_EVALUATION",
    });
  }

  const profile = getProfile();
  try {
    const exported = await exportCareerOpsUserLayer();
    input.onLine?.("stdout", exportSummaryLine(exported));
  } catch (err) {
    if (err?.code !== "EMPTY_MASTER_CV") throw err;
    input.onLine?.("stderr", err.message);
  }
  let markdown = null;
  if (input.provider === "codex") {
    try {
      markdown = await codexCover({
        job,
        evaluation,
        profile,
        onLine: input.onLine,
      });
    } catch (err) {
      input.onLine?.("stderr", `Codex cover failed: ${err?.message || err}`);
    }
  }
  if (!markdown) {
    input.onLine?.("stdout", "Using template cover draft from evaluation…");
    markdown = fallbackCover({ job, profile, evaluation });
  }

  const db = getDb();
  ensureJobColumns(db);
  db.prepare(`UPDATE inbox_jobs SET cover_md = ?, updated_at = ? WHERE id = ?`).run(
    markdown,
    nowIso(),
    jobId,
  );

  // Also write to data/covers for continuity.
  try {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const dir = join(dataRoot(), "covers");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `job-${jobId}.md`), markdown, "utf8");
  } catch {
    /* non-fatal */
  }

  input.onLine?.("stdout", "Cover letter draft saved");
  return { jobId, evaluationId: evaluation.id, markdown };
}

export function getJobCover(jobId) {
  const db = getDb();
  ensureJobColumns(db);
  const row = db.prepare(`SELECT cover_md FROM inbox_jobs WHERE id = ?`).get(jobId);
  return row?.cover_md || null;
}
