import { spawn } from "node:child_process";
import { writeFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { codeRoot, dataRoot, ensureDataLayout, portalsPath } from "./paths.mjs";
import {
  upsertInboxJobs,
  exportPortalsYaml,
  exportPipelineMarkdown,
  syncFromScannerFiles,
  listInboxJobs,
  getDb,
} from "./db.mjs";
import { ensureCompanyForName } from "./companies.mjs";

function runNodeScript(scriptName, args = [], { onLine } = {}) {
  const code = codeRoot();
  const script = join(code, scriptName);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: code,
      env: {
        ...process.env,
        CAREER_OPS_ROOT: dataRoot(),
        CAREER_OPS_CODE_ROOT: code,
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

export async function captureJob({ url, company = "", role = "", note = "" }) {
  await ensureDataLayout();
  if (!url?.trim()) throw new Error("url is required");
  const job = {
    url: url.trim(),
    company: company.trim() || "Unknown",
    role: role.trim() || "Captured role",
    note: note.trim() || undefined,
    done: false,
    status: "inbox",
  };
  upsertInboxJobs([job]);
  ensureCompanyForName(job.company);
  await exportPipelineMarkdown();
  return { ok: true, job: listInboxJobs({ status: "inbox" }).find((j) => j.url === job.url) };
}

export async function importLinkedInAlert({ text }) {
  await ensureDataLayout();
  if (!text?.trim()) throw new Error("Paste a LinkedIn alert email or text");
  await exportPortalsYaml();
  await exportPipelineMarkdown();

  const dir = join(dataRoot(), "imports");
  await mkdir(dir, { recursive: true });
  const file = join(dir, `linkedin-${Date.now()}.txt`);
  await writeFile(file, text, "utf8");

  // Prefer upstream linkedin-import when present; otherwise parse URLs locally.
  const script = join(codeRoot(), "linkedin-import.mjs");
  if (existsSync(script)) {
    const result = await runNodeScript("linkedin-import.mjs", [file]);
    await syncFromScannerFiles();
    return {
      ok: result.exitCode === 0,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    };
  }

  const urls = [
    ...text.matchAll(/https?:\/\/[\w.-]*linkedin\.com\/jobs\/view\/[^\s)>\]]+/gi),
  ].map((m) => m[0].replace(/[.,;]+$/, ""));
  const unique = [...new Set(urls)];
  const jobs = unique.map((url) => ({
    url,
    company: "LinkedIn",
    role: "LinkedIn alert",
    status: "inbox",
    done: false,
  }));
  upsertInboxJobs(jobs);
  await exportPipelineMarkdown();
  return { ok: true, imported: jobs.length, mode: "url-extract" };
}

export async function runLivenessCheck({ onLine } = {}) {
  await ensureDataLayout();
  await exportPipelineMarkdown();
  const script = join(codeRoot(), "check-liveness.mjs");
  if (!existsSync(script)) {
    throw new Error("check-liveness.mjs not found in career-ops-ref");
  }
  const result = await runNodeScript(
    "check-liveness.mjs",
    ["--tracker", "--status=Evaluated,Applied"],
    { onLine },
  );
  return {
    ok: result.exitCode === 0,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

export async function detectReposts({ onLine } = {}) {
  await ensureDataLayout();
  const script = join(codeRoot(), "detect-reposts.mjs");
  if (!existsSync(script)) {
    throw new Error("detect-reposts.mjs not found in career-ops-ref");
  }
  const result = await runNodeScript("detect-reposts.mjs", ["--json"], { onLine });
  let clusters = [];
  try {
    const start = result.stdout.indexOf("[");
    const end = result.stdout.lastIndexOf("]");
    if (start >= 0 && end > start) {
      clusters = JSON.parse(result.stdout.slice(start, end + 1));
    } else {
      const objStart = result.stdout.indexOf("{");
      const objEnd = result.stdout.lastIndexOf("}");
      if (objStart >= 0 && objEnd > objStart) {
        const parsed = JSON.parse(result.stdout.slice(objStart, objEnd + 1));
        clusters = parsed.clusters || parsed.reposts || [];
      }
    }
  } catch {
    clusters = [];
  }

  // Tag matching inbox jobs with repost label
  const db = getDb();
  let tagged = 0;
  for (const cluster of clusters) {
    const urls = [
      ...(cluster.urls || []),
      cluster.url,
      ...(cluster.postings || []).map((p) => p.url),
    ].filter(Boolean);
    for (const url of urls) {
      const row = db.prepare(`SELECT id, labels_json FROM inbox_jobs WHERE url = ?`).get(url);
      if (!row) continue;
      let labels = {};
      try {
        labels = JSON.parse(row.labels_json || "{}");
      } catch {
        labels = {};
      }
      labels.repost = "1";
      db.prepare(`UPDATE inbox_jobs SET labels_json = ?, updated_at = ? WHERE id = ?`).run(
        JSON.stringify(labels),
        new Date().toISOString(),
        row.id,
      );
      tagged += 1;
    }
  }

  return {
    ok: result.exitCode === 0,
    exitCode: result.exitCode,
    clusters: clusters.length,
    tagged,
    stdout: result.stdout,
  };
}

export async function validatePortals({ onLine } = {}) {
  await ensureDataLayout();
  await exportPortalsYaml();
  const result = await runNodeScript(
    "validate-portals.mjs",
    ["--file", portalsPath()],
    { onLine },
  );
  return {
    ok: result.exitCode === 0,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

export async function verifyPortals({ onLine } = {}) {
  await ensureDataLayout();
  await exportPortalsYaml();
  const result = await runNodeScript(
    "verify-portals.mjs",
    ["--file", portalsPath()],
    { onLine },
  );
  return {
    ok: result.exitCode === 0,
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
  };
}

export function portalHealthSummary() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT company, status, timestamp FROM portal_health
       ORDER BY timestamp DESC LIMIT 200`,
    )
    .all();
  const byCompany = new Map();
  for (const row of rows) {
    if (byCompany.has(row.company)) continue;
    byCompany.set(row.company, row);
  }
  return {
    latest: [...byCompany.values()],
    totalRows: rows.length,
  };
}

export function scanYieldSummary() {
  const db = getDb();
  const runs = db
    .prepare(
      `SELECT timestamp, status, payload_json FROM scan_runs
       ORDER BY timestamp DESC, id DESC LIMIT 20`,
    )
    .all()
    .map((r) => {
      let payload = {};
      try {
        payload = JSON.parse(r.payload_json);
      } catch {
        payload = {};
      }
      return {
        timestamp: r.timestamp,
        status: r.status,
        scanned: payload.scanned,
        found: payload.found,
        filtered: payload.filtered,
        added: payload.added,
      };
    });
  const historyCount = db
    .prepare(`SELECT COUNT(*) AS n FROM scan_history`)
    .get()?.n;
  const inboxCount = db
    .prepare(`SELECT COUNT(*) AS n FROM inbox_jobs WHERE status = 'inbox'`)
    .get()?.n;
  return { runs, historyCount, inboxCount };
}
