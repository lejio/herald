import { spawn } from "node:child_process";
import { join } from "node:path";
import {
  codeRoot,
  dataRoot,
  ensureDataLayout,
  scanRunsPath,
} from "./paths.mjs";
import {
  exportPortalsYaml,
  exportPipelineMarkdown,
  syncFromScannerFiles,
  listScanRuns,
} from "./db.mjs";

/**
 * Spawn career-ops-ref scan.mjs and stream stdout/stderr lines.
 * Exports SQLite → scanner files first, then imports results back afterward.
 * @param {{
 *   dryRun?: boolean,
 *   company?: string,
 *   since?: number|string,
 *   verify?: boolean,
 *   postedAfter?: string,
 *   postedBefore?: string,
 *   headedFallback?: boolean,
 *   throttle?: boolean|number|string,
 *   includeBlacklisted?: boolean,
 *   rediscover404?: boolean,
 *   quiet?: boolean,
 *   json?: boolean,
 *   onLine?: (stream: 'stdout' | 'stderr', line: string) => void,
 * }} opts
 */
export async function runScan(opts = {}) {
  await ensureDataLayout();
  // Scanner still reads portals.yml / pipeline.md / TSV under CAREER_OPS_ROOT.
  await exportPortalsYaml();
  await exportPipelineMarkdown();

  const code = codeRoot();
  const data = dataRoot();
  const script = join(code, "scan.mjs");
  const args = [script];

  if (opts.dryRun) args.push("--dry-run");
  if (opts.json !== false) args.push("--json");
  if (opts.company) args.push("--company", String(opts.company));
  if (opts.since != null && opts.since !== "") {
    args.push("--since", String(opts.since));
  }
  if (opts.verify) args.push("--verify");
  if (opts.postedAfter) args.push("--posted-after", String(opts.postedAfter));
  if (opts.postedBefore) args.push("--posted-before", String(opts.postedBefore));
  if (opts.headedFallback) args.push("--headed-fallback");
  if (opts.throttle === true) args.push("--throttle");
  else if (opts.throttle != null && opts.throttle !== "" && opts.throttle !== false) {
    args.push(`--throttle=${opts.throttle}`);
  }
  if (opts.includeBlacklisted) args.push("--include-blacklisted");
  if (opts.rediscover404) args.push("--rediscover-404");
  if (opts.quiet) args.push("--quiet");

  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: code,
      env: {
        ...process.env,
        CAREER_OPS_ROOT: data,
        CAREER_OPS_CODE_ROOT: code,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";
    let receipt = null;
    let stdoutBuf = "";
    let stderrBuf = "";

    const handle = (stream, chunk) => {
      const text = chunk.toString("utf8");
      if (stream === "stdout") {
        stdout += text;
        stdoutBuf += text;
      } else {
        stderr += text;
        stderrBuf += text;
      }
      let buf = stream === "stdout" ? stdoutBuf : stderrBuf;
      const lines = buf.split(/\r?\n/);
      const incomplete = lines.pop() ?? "";
      if (stream === "stdout") stdoutBuf = incomplete;
      else stderrBuf = incomplete;
      for (const line of lines) {
        if (!line) continue;
        opts.onLine?.(stream, line);
      }
    };

    child.stdout.on("data", (c) => handle("stdout", c));
    child.stderr.on("data", (c) => handle("stderr", c));
    child.on("error", reject);
    child.on("close", (codeExit) => {
      if (stdoutBuf) opts.onLine?.("stdout", stdoutBuf);
      if (stderrBuf) opts.onLine?.("stderr", stderrBuf);

      const trimmed = stdout.trim();
      if (trimmed) {
        try {
          const start = trimmed.indexOf("{");
          const end = trimmed.lastIndexOf("}");
          if (start >= 0 && end > start) {
            receipt = JSON.parse(trimmed.slice(start, end + 1));
          }
        } catch {
          /* keep raw */
        }
      }
      resolve({
        exitCode: codeExit ?? 1,
        stdout,
        stderr,
        receipt,
      });
    });
  });

  try {
    await syncFromScannerFiles();
  } catch (err) {
    opts.onLine?.(
      "stderr",
      `[project-x] failed to sync scanner files into SQLite: ${err?.message || err}`,
    );
  }

  return result;
}

/**
 * Recent scan runs from SQLite (newest first).
 * @param {{ limit?: number }} [opts]
 */
export async function listScanHistory(opts = {}) {
  await ensureDataLayout();
  const runs = listScanRuns({ limit: opts.limit });
  return { runs, path: scanRunsPath(), source: "sqlite" };
}
