/**
 * Obscura CDP session manager for Herald.
 *
 * Starts `obscura serve --stealth` (anonymous: no --storage-dir), connects
 * puppeteer-core over CDP, and opens a fresh BrowserContext per page so
 * cookies/localStorage never persist across checks. Reusable later for apply.
 *
 * Requires a render+stealth Obscura build that supports `serve`. Point
 * HERALD_OBSCURA_BIN, PROJECT_X_OBSCURA_BIN, or CAREER_OPS_OBSCURA_BIN at that binary.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, access, constants as fsConstants } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { envFirst, workspaceRoot } from "./paths.mjs";

/** @typedef {import('puppeteer-core').Browser} Browser */
/** @typedef {import('puppeteer-core').Page} Page */

/** @type {{
 *   child: import('node:child_process').ChildProcess,
 *   browser: Browser,
 *   wsEndpoint: string,
 *   readyFile: string,
 *   scratch: string,
 * } | null} */
let activeSession = null;

export function resolveObscuraBin() {
  const fromEnv = envFirst(
    "HERALD_OBSCURA_BIN",
    "PROJECT_X_OBSCURA_BIN",
    "CAREER_OPS_OBSCURA_BIN",
  );
  if (fromEnv) return resolve(fromEnv);
  return resolve(
    workspaceRoot,
    "career-ops-tools",
    "obscura-v0.2.6",
    "obscura",
  );
}

async function assertExecutable(bin) {
  if (!existsSync(bin)) {
    throw new Error(
      `Obscura binary not found at ${bin}. Set HERALD_OBSCURA_BIN to a render+stealth Obscura build that supports \`serve\`.`,
    );
  }
  try {
    await access(bin, fsConstants.X_OK);
  } catch {
    throw new Error(`Obscura binary is not executable: ${bin}`);
  }
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      server.close((err) => (err ? reject(err) : resolvePort(port)));
    });
    server.on("error", reject);
  });
}

/**
 * Parse Obscura `--ready-file` contents into a puppeteer browserWSEndpoint.
 * Official Obscura writes JSON:
 *   {"pid":…,"host":"127.0.0.1","port":49164,"websocket_path":"/devtools/browser"}
 * Older/plain formats: ws URL, host:port, or bare port.
 * @param {string} text
 * @returns {string | null}
 */
export function parseReadyFileText(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return null;

  if (raw.startsWith("{")) {
    try {
      const ready = JSON.parse(raw);
      const host = ready.host || "127.0.0.1";
      const port = ready.port;
      if (port == null || port === "") return null;
      const path =
        typeof ready.websocket_path === "string" && ready.websocket_path
          ? ready.websocket_path.startsWith("/")
            ? ready.websocket_path
            : `/${ready.websocket_path}`
          : "/devtools/browser";
      return `ws://${host}:${port}${path}`;
    } catch {
      return null;
    }
  }

  if (raw.startsWith("ws://") || raw.startsWith("wss://")) return raw;
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(raw) || /^\[.+\]:\d+$/.test(raw)) {
    return `ws://${raw}`;
  }
  if (/^:\d+$/.test(raw) || /^\d+$/.test(raw)) {
    const port = raw.replace(/^:/, "");
    return `ws://127.0.0.1:${port}`;
  }
  // host:port without scheme
  if (/^.+:\d+$/.test(raw)) return `ws://${raw}`;
  return null;
}

async function waitForReadyFile(readyFile, child, timeoutMs = 30_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (child.exitCode != null) {
      throw new Error(
        `Obscura serve exited early (code ${child.exitCode}). CDP serve needs a render+stealth Obscura build — the no-render archive cannot host a browser session.`,
      );
    }
    try {
      const endpoint = parseReadyFileText(await readFile(readyFile, "utf8"));
      if (endpoint) return endpoint;
    } catch {
      /* not ready */
    }
    await delay(100);
  }
  throw new Error(
    `Timed out waiting for Obscura CDP ready file (${readyFile}). Confirm HERALD_OBSCURA_BIN points at a render+stealth build.`,
  );
}

/**
 * Start Obscura serve --stealth and connect puppeteer-core.
 * @param {{ stealth?: boolean, onLog?: (line: string) => void }} [opts]
 */
export async function startSession(opts = {}) {
  if (activeSession) {
    throw new Error("An Obscura session is already running");
  }

  const bin = resolveObscuraBin();
  await assertExecutable(bin);

  const scratch = await mkdtemp(join(tmpdir(), "herald-obscura-"));
  const readyFile = join(scratch, "ready");
  const port = await freePort();
  const stealth = opts.stealth !== false;

  const args = [];
  if (stealth) args.push("--stealth");
  args.push(
    "serve",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--ready-file",
    readyFile,
    "--quiet",
  );

  opts.onLog?.(
    `[herald] starting Obscura CDP serve (anonymous/stealth) on 127.0.0.1:${port}`,
  );

  const child = spawn(bin, args, {
    cwd: scratch,
    env: {
      PATH: "/usr/bin:/bin:/usr/local/bin",
      HOME: scratch,
      TMPDIR: scratch,
      // Do not inherit cookies, proxies, or API tokens into the browser process.
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stderr = "";
  child.stderr?.on("data", (c) => {
    stderr += c.toString("utf8");
  });
  child.stdout?.on("data", () => {});

  let wsEndpoint;
  try {
    wsEndpoint = await waitForReadyFile(readyFile, child);
  } catch (err) {
    try {
      child.kill("SIGTERM");
    } catch {
      /* ignore */
    }
    await rm(scratch, { recursive: true, force: true }).catch(() => {});
    const hint = stderr.trim() ? ` Obscura stderr: ${stderr.trim().slice(0, 400)}` : "";
    throw new Error(`${err.message}${hint}`);
  }

  const puppeteer = await import("puppeteer-core");
  /** @type {Browser} */
  let browser;
  try {
    browser = await puppeteer.default.connect({
      browserWSEndpoint: wsEndpoint,
      // Anonymous: never default to a persistent profile.
      defaultViewport: { width: 1280, height: 720 },
    });
  } catch (err) {
    try {
      child.kill("SIGTERM");
    } catch {
      /* ignore */
    }
    await rm(scratch, { recursive: true, force: true }).catch(() => {});
    throw new Error(
      `Failed to connect puppeteer-core to Obscura at ${wsEndpoint}: ${err?.message || err}`,
    );
  }

  activeSession = { child, browser, wsEndpoint, readyFile, scratch };
  opts.onLog?.(`[herald] Obscura CDP connected (${wsEndpoint})`);
  return activeSession;
}

export function getSession() {
  return activeSession;
}

export async function stopSession() {
  const session = activeSession;
  activeSession = null;
  if (!session) return;

  try {
    await session.browser.disconnect();
  } catch {
    /* ignore */
  }
  try {
    session.child.kill("SIGTERM");
  } catch {
    /* ignore */
  }
  await delay(500);
  try {
    if (session.child.exitCode == null) session.child.kill("SIGKILL");
  } catch {
    /* ignore */
  }
  await rm(session.scratch, { recursive: true, force: true }).catch(() => {});
}

/**
 * Open a fresh anonymous BrowserContext + page, run fn, then dispose.
 * @template T
 * @param {(page: Page) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withPage(fn) {
  if (!activeSession) {
    throw new Error("No Obscura session — call startSession() first");
  }
  const context = await activeSession.browser.createBrowserContext();
  const page = await context.newPage();
  try {
    return await fn(page);
  } finally {
    try {
      await page.close();
    } catch {
      /* ignore */
    }
    try {
      await context.close();
    } catch {
      /* ignore */
    }
  }
}

/**
 * Open a fresh anonymous BrowserContext + page and keep it open until the
 * caller invokes `close()`. Use for long-lived flows (e.g. apply) where
 * `withPage` would dispose the page as soon as the callback returns.
 * @returns {Promise<{ page: Page, close: () => Promise<void> }>}
 */
export async function openPage() {
  if (!activeSession) {
    throw new Error("No Obscura session — call startSession() first");
  }
  const context = await activeSession.browser.createBrowserContext();
  let page;
  try {
    page = await context.newPage();
  } catch (err) {
    await context.close().catch(() => {});
    throw err;
  }
  let closed = false;
  return {
    page,
    async close() {
      if (closed) return;
      closed = true;
      await page.close().catch(() => {});
      await context.close().catch(() => {});
    },
  };
}

// Allow `node bridge/obscura-browser.mjs` smoke check of binary resolution.
if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  console.log(resolveObscuraBin());
}
