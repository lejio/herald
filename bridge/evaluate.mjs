import { spawn } from "node:child_process";
import { writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { getDb, listInboxJobs } from "./db.mjs";
import { codeRoot, dataRoot, ensureDataLayout } from "./paths.mjs";
import { getCachedJdText } from "./job-details.mjs";

function nowIso() {
  return new Date().toISOString();
}

function getAiSettings() {
  const db = getDb();
  const row = db
    .prepare(`SELECT value_json FROM settings WHERE key = ?`)
    .get("ai");
  if (row?.value_json) {
    try {
      return JSON.parse(row.value_json);
    } catch {
      /* fall through */
    }
  }
  return {
    provider: process.env.PROJECT_X_AI_PROVIDER || "chatgpt",
    apiKey: process.env.OPENAI_API_KEY || "",
    baseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
  };
}

export function getEvaluateSettings() {
  return getAiSettings();
}

export function setEvaluateSettings(input = {}) {
  const current = getAiSettings();
  const next = {
    provider: input.provider || current.provider || "chatgpt",
    apiKey: input.apiKey !== undefined ? input.apiKey : current.apiKey,
    baseUrl: input.baseUrl || current.baseUrl,
    model: input.model || current.model,
  };
  getDb()
    .prepare(
      `INSERT INTO settings (key, value_json) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
    )
    .run("ai", JSON.stringify(next));
  return { ...next, apiKey: next.apiKey ? "••••••••" : "" };
}

function parseScore(report) {
  const m = String(report || "").match(/(\d+(?:\.\d+)?)\s*\/\s*5/);
  return m ? Number(m[1]) : null;
}

function parseVerdict(report) {
  const text = String(report || "");
  const m =
    text.match(/##\s*Verdict[^\n]*\n+([^\n]+)/i) ||
    text.match(/\*\*Verdict:\*\*\s*([^\n]+)/i);
  return m ? m[1].trim().slice(0, 240) : null;
}

async function runChatGptEval({ jdText, settings, onLine }) {
  const code = codeRoot();
  const script = join(code, "openai-eval.mjs");
  const jdDir = join(dataRoot(), "jds");
  await mkdir(jdDir, { recursive: true });
  const jdFile = join(jdDir, `project-x-${Date.now()}.txt`);
  await writeFile(jdFile, jdText, "utf8");

  const args = [
    script,
    "--file",
    jdFile,
    "--url",
    settings.baseUrl || "https://api.openai.com/v1",
    "--model",
    settings.model || "gpt-4.1-mini",
  ];
  if (settings.apiKey) args.push("--key", settings.apiKey);

  return await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: code,
      env: {
        ...process.env,
        CAREER_OPS_ROOT: dataRoot(),
        CAREER_OPS_CODE_ROOT: code,
        OPENAI_API_KEY: settings.apiKey || process.env.OPENAI_API_KEY || "",
        OPENAI_BASE_URL: settings.baseUrl || process.env.OPENAI_BASE_URL || "",
        OPENAI_MODEL: settings.model || process.env.OPENAI_MODEL || "",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => {
      const t = c.toString("utf8");
      stdout += t;
      for (const line of t.split(/\r?\n/).filter(Boolean)) onLine?.("stdout", line);
    });
    child.stderr.on("data", (c) => {
      const t = c.toString("utf8");
      stderr += t;
      for (const line of t.split(/\r?\n/).filter(Boolean)) onLine?.("stderr", line);
    });
    child.on("error", reject);
    child.on("close", (codeExit) => {
      resolve({ exitCode: codeExit ?? 1, stdout, stderr });
    });
  });
}

async function runCodexEval({ jdText, onLine }) {
  const prompt = `Evaluate this job posting with career-ops oferta mode. Return a markdown report with a 1-5 score and a short verdict.\n\nJD:\n${jdText}`;
  return await new Promise((resolve, reject) => {
    const child = spawn("codex", ["exec", prompt], {
      cwd: codeRoot(),
      env: {
        ...process.env,
        CAREER_OPS_ROOT: dataRoot(),
        CAREER_OPS_CODE_ROOT: codeRoot(),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c) => {
      const t = c.toString("utf8");
      stdout += t;
      for (const line of t.split(/\r?\n/).filter(Boolean)) onLine?.("stdout", line);
    });
    child.stderr.on("data", (c) => {
      const t = c.toString("utf8");
      stderr += t;
      for (const line of t.split(/\r?\n/).filter(Boolean)) onLine?.("stderr", line);
    });
    child.on("error", reject);
    child.on("close", (codeExit) => {
      resolve({ exitCode: codeExit ?? 1, stdout, stderr });
    });
  });
}

export async function evaluateJob({ jobId, jdText, provider, onLine } = {}) {
  await ensureDataLayout();
  const settings = getAiSettings();
  const useProvider = provider || settings.provider || "chatgpt";

  let job = null;
  if (jobId) {
    job = listInboxJobs({ includeDone: true }).find((j) => j.id === Number(jobId));
    if (!job) throw new Error("Job not found");
  }

  // Prefer an explicit JD, then the JD cached by the job detail panel, and only
  // then fall back to the bare company/role/url header.
  const cachedJd = !jdText && job?.id ? getCachedJdText(job.id) : null;
  const header = [job?.company, job?.role, job?.url].filter(Boolean).join("\n");
  const text =
    jdText ||
    (cachedJd ? `${header}\n\n${cachedJd}` : "") ||
    header ||
    "";
  if (!text.trim()) throw new Error("JD text is required");

  let result;
  if (useProvider === "codex") {
    result = await runCodexEval({ jdText: text, onLine });
  } else {
    if (!settings.apiKey && !process.env.OPENAI_API_KEY) {
      throw new Error("OpenAI API key required for ChatGPT evaluation");
    }
    result = await runChatGptEval({ jdText: text, settings, onLine });
  }

  const report = result.stdout.trim() || result.stderr.trim();
  const score = parseScore(report);
  const verdict = parseVerdict(report);
  const ts = nowIso();
  const db = getDb();
  const info = db
    .prepare(
      `INSERT INTO evaluations
        (job_id, url, company, role, score, verdict, report_md, provider, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      job?.id ?? null,
      job?.url ?? null,
      job?.company ?? null,
      job?.role ?? null,
      score,
      verdict,
      report,
      useProvider,
      useProvider === "codex" ? "codex" : settings.model,
      ts,
    );
  const evaluationId = Number(info.lastInsertRowid);
  if (job?.id) {
    db.prepare(`UPDATE inbox_jobs SET evaluation_id = ?, updated_at = ? WHERE id = ?`).run(
      evaluationId,
      ts,
      job.id,
    );
  }

  return {
    id: evaluationId,
    jobId: job?.id ?? null,
    score,
    verdict,
    provider: useProvider,
    model: useProvider === "codex" ? "codex" : settings.model,
    reportMd: report,
    exitCode: result.exitCode,
    createdAt: ts,
  };
}

export function getEvaluation(id) {
  const row = getDb().prepare(`SELECT * FROM evaluations WHERE id = ?`).get(id);
  if (!row) throw new Error("Evaluation not found");
  return {
    id: row.id,
    jobId: row.job_id,
    url: row.url,
    company: row.company,
    role: row.role,
    score: row.score,
    verdict: row.verdict,
    reportMd: row.report_md,
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
  };
}
