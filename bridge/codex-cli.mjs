/**
 * Shared Codex CLI helpers for Herald evaluate / draft workers.
 * Codex uses its own ChatGPT-account model catalog, which is separate from
 * the ChatGPT API model stored for assistant / API evaluation.
 */

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fenceCodexArgs } from "./cli-fencing.mjs";

const MODEL_CACHE_MS = 60_000;
/** @type {{ at: number, models: { id: string, display: string, visibility: string }[] } | null} */
let modelCache = null;

export function readCodexConfigModel() {
  try {
    const text = readFileSync(join(homedir(), ".codex", "config.toml"), "utf8");
    const match = text.match(/^\s*model\s*=\s*"([^"]+)"/m);
    return match?.[1]?.trim() || "";
  } catch {
    return "";
  }
}

/**
 * @param {string} text
 * @returns {{ id: string, display: string, visibility: string }[]}
 */
export function parseCodexModelCatalog(text) {
  try {
    const data = JSON.parse(String(text || ""));
    const raw = Array.isArray(data) ? data : data?.models;
    const list = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? Object.values(raw) : [];
    return list
      .map((m) => ({
        id: String(m?.id || m?.slug || m?.name || m?.model || "").trim(),
        display: String(m?.display_name || m?.label || m?.id || "").trim(),
        visibility: String(m?.visibility || "list"),
      }))
      .filter((m) => m.id);
  } catch {
    return [];
  }
}

function listedModels(models) {
  const listed = models.filter((m) => m.visibility === "list");
  return listed.length ? listed : models;
}

/**
 * @param {{ spawnImpl?: typeof spawn, now?: number }} [opts]
 */
export async function listCodexModels(opts = {}) {
  const now = opts.now ?? Date.now();
  if (!opts.spawnImpl && modelCache && now - modelCache.at < MODEL_CACHE_MS) {
    return modelCache.models;
  }
  const spawnFn = opts.spawnImpl || spawn;
  const models = await new Promise((resolve) => {
    const child = spawnFn("codex", ["debug", "models"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    child.stdout?.on("data", (c) => {
      stdout += c.toString("utf8");
    });
    child.on("error", () => resolve([]));
    child.on("close", () => resolve(parseCodexModelCatalog(stdout)));
  });
  if (!opts.spawnImpl) modelCache = { at: now, models };
  return models;
}

/**
 * Pick a Codex model Herald can actually run.
 * Prefers an explicit Settings value, then a still-available config.toml model,
 * then the first listed ChatGPT-account model.
 *
 * @param {{ preferred?: string, models?: { id: string, visibility?: string }[], configModel?: string }} [input]
 */
export function pickCodexModel(input = {}) {
  const models = Array.isArray(input.models) ? input.models : [];
  const ids = new Set(models.map((m) => m.id));
  const listed = listedModels(models).map((m) => m.id);
  const preferred = String(input.preferred || "").trim();
  if (preferred && (!ids.size || ids.has(preferred))) return { model: preferred, fallbackFrom: null };
  const configModel = String(input.configModel ?? readCodexConfigModel()).trim();
  if (configModel && (!ids.size || ids.has(configModel))) {
    return { model: preferred || "", fallbackFrom: null };
  }
  if (listed[0]) {
    return { model: listed[0], fallbackFrom: preferred || configModel || null };
  }
  return { model: preferred || "", fallbackFrom: null };
}

export async function resolveCodexModel(preferred, opts = {}) {
  const models = opts.models || (await listCodexModels(opts));
  return { ...pickCodexModel({ preferred, models, configModel: opts.configModel }), models };
}

export function buildCodexExecArgs(prompt, capabilities, model) {
  const argv = model ? ["exec", "-m", model, prompt] : ["exec", prompt];
  return fenceCodexArgs(argv, capabilities);
}

const BANNER_RX =
  /^(Reading additional input from stdin|OpenAI Codex|workdir:|model:|provider:|approval:|sandbox:|reasoning |session id:|user$|-{3,})/i;

/**
 * Turn Codex stderr/stdout into a short user-facing error.
 * @param {{ exitCode?: number | null, stderr?: string, stdout?: string }} result
 */
export function formatCodexFailure(result = {}) {
  const text = `${result.stderr || ""}\n${result.stdout || ""}`;
  const matches = [...text.matchAll(/ERROR:\s*(\{.*\})/g)];
  for (let i = matches.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(matches[i][1]);
      const msg = parsed?.error?.message || parsed?.message;
      if (msg) return String(msg);
    } catch {
      /* keep looking */
    }
  }
  const useful = String(result.stderr || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !BANNER_RX.test(l) && !/^warning:/i.test(l));
  if (useful.length) return useful.slice(-6).join(" ");
  if (result.exitCode) return `Codex exited with code ${result.exitCode}.`;
  return "Codex returned no output.";
}

/**
 * @param {{
 *   prompt: string,
 *   capabilities: { writes: boolean, network: false|"search"|"fetch" },
 *   model?: string,
 *   cwd?: string,
 *   env?: NodeJS.ProcessEnv,
 *   signal?: AbortSignal,
 *   onLine?: (stream: string, line: string) => void,
 * }} input
 */
export function spawnCodex(input) {
  const args = buildCodexExecArgs(input.prompt, input.capabilities, input.model);
  return new Promise((resolve, reject) => {
    const child = spawn("codex", args, {
      cwd: input.cwd,
      env: input.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const onAbort = () => {
      try {
        child.kill("SIGTERM");
      } catch {
        /* ignore */
      }
    };
    if (input.signal) {
      if (input.signal.aborted) {
        onAbort();
        reject(Object.assign(new Error("Aborted"), { status: 499 }));
        return;
      }
      input.signal.addEventListener("abort", onAbort, { once: true });
    }
    child.stdout.on("data", (c) => {
      const t = c.toString("utf8");
      stdout += t;
      if (input.onLine) {
        for (const line of t.split(/\r?\n/).filter(Boolean)) input.onLine("stdout", line);
      }
    });
    child.stderr.on("data", (c) => {
      const t = c.toString("utf8");
      stderr += t;
      if (input.onLine) {
        for (const line of t.split(/\r?\n/).filter(Boolean)) input.onLine("stderr", line);
      }
    });
    child.on("error", (err) => {
      input.signal?.removeEventListener("abort", onAbort);
      const msg =
        err?.code === "ENOENT"
          ? "Codex CLI not found. Install Codex or switch to ChatGPT API in Settings → AI."
          : err?.message || String(err);
      reject(Object.assign(new Error(msg), { status: 502, code: "CODEX_MISSING" }));
    });
    child.on("close", (code) => {
      input.signal?.removeEventListener("abort", onAbort);
      resolve({ exitCode: code ?? 1, stdout, stderr, args });
    });
  });
}

export function resetCodexModelCacheForTests() {
  modelCache = null;
}
