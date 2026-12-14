/**
 * Visible (headed) browser for the apply flow.
 *
 * Obscura is headless, so to let the user see and use the real application
 * page this launches an installed Chromium-based browser over CDP
 * (puppeteer-core) in a normal window, positioned beside the Herald window.
 * The same field scan / fill / submit logic in apply-session.mjs drives it.
 *
 * Override the binary with HERALD_BROWSER_BIN or PROJECT_X_BROWSER_BIN. By default a dedicated
 * profile under the data root is used (so ATS logins persist); if that profile
 * is locked a throwaway profile is used instead.
 */

import { existsSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { dataRoot } from "./paths.mjs";

const MAC = "/Applications";
const CANDIDATES = [
  `${MAC}/Google Chrome.app/Contents/MacOS/Google Chrome`,
  `${MAC}/Brave Browser.app/Contents/MacOS/Brave Browser`,
  `${MAC}/Chromium.app/Contents/MacOS/Chromium`,
  `${MAC}/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`,
  `${MAC}/Arc.app/Contents/MacOS/Arc`,
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
];

/** @returns {string | null} */
export function findBrowserBin(env = process.env, exists = existsSync) {
  const fromEnv = (env.HERALD_BROWSER_BIN || env.PROJECT_X_BROWSER_BIN)?.trim();
  if (fromEnv) return exists(fromEnv) ? fromEnv : null;
  for (const c of CANDIDATES) if (exists(c)) return c;
  // Playwright's bundled Chromium, if present.
  const pw = join(homedir(), "Library", "Caches", "ms-playwright");
  try {
    const dirs = readdirSync(pw)
      .filter((d) => /^chromium-\d+$/.test(d))
      .sort()
      .reverse();
    for (const d of dirs) {
      const p = join(
        pw,
        d,
        "chrome-mac",
        "Chromium.app",
        "Contents",
        "MacOS",
        "Chromium",
      );
      if (exists(p)) return p;
    }
  } catch {
    /* no playwright cache */
  }
  return null;
}

const clampInt = (n, lo, hi) => Math.round(Math.min(hi, Math.max(lo, n)));

/**
 * True when Chromium has already written window/profile state under `dir`.
 * Used to avoid re-forcing `--window-size` over the user's last geometry.
 * @param {string} dir
 * @param {(p: string) => boolean} [exists]
 */
export function profileHasWindowState(dir, exists = existsSync) {
  return exists(join(dir, "Local State")) || exists(join(dir, "Default"));
}

/**
 * Validate a window rectangle from the client. Returns null when unusable.
 * @param {unknown} p
 * @returns {{ x: number, y: number, width: number, height: number } | null}
 */
export function normalizePlacement(p) {
  if (!p || typeof p !== "object") return null;
  const { x, y, width, height } = /** @type {any} */ (p);
  if (![x, y, width, height].every((n) => typeof n === "number" && Number.isFinite(n))) {
    return null;
  }
  return {
    x: clampInt(x, -10_000, 20_000),
    y: clampInt(y, -10_000, 20_000),
    width: clampInt(width, 480, 4000),
    height: clampInt(height, 400, 3000),
  };
}

/**
 * Launch a visible browser window and return its first page.
 * @param {{
 *   placement?: { x: number, y: number, width: number, height: number } | null,
 *   bin?: string | null,
 *   launch?: Function,
 *   profileDir?: string,
 * }} [opts]
 * @returns {Promise<{
 *   page: import('puppeteer-core').Page,
 *   close: () => Promise<void>,
 *   onClosed: (cb: () => void) => void,
 *   bin: string,
 * }>}
 */
export async function launchVisiblePage(opts = {}) {
  const bin = opts.bin !== undefined ? opts.bin : findBrowserBin();
  if (!bin) {
    const err = new Error(
      "No Chrome-compatible browser found. Install Google Chrome or set HERALD_BROWSER_BIN.",
    );
    /** @type {any} */ (err).code = "NO_BROWSER";
    throw err;
  }
  let launch = opts.launch;
  if (!launch) {
    const puppeteer = (await import("puppeteer-core")).default;
    launch = puppeteer.launch.bind(puppeteer);
  }

  const pl = normalizePlacement(opts.placement);
  /** @param {boolean} forcePlace */
  const launchArgs = (forcePlace) => {
    const args = [
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-blink-features=AutomationControlled",
    ];
    // Only force geometry on a brand-new profile. Chromium remembers the last
    // window size in the profile; re-applying `--window-size` on every Focused
    // Apply open (or next job) is what made the window jump.
    if (pl && forcePlace) {
      args.push(`--window-position=${pl.x},${pl.y}`, `--window-size=${pl.width},${pl.height}`);
    }
    return args;
  };

  const baseOptions = {
    executablePath: bin,
    headless: false,
    defaultViewport: null,
    ignoreDefaultArgs: ["--enable-automation"],
  };

  let scratch = null;
  let browser;
  const persistent = opts.profileDir ?? join(dataRoot(), "apply-browser-profile");
  try {
    await mkdir(persistent, { recursive: true });
    browser = await launch({
      ...baseOptions,
      userDataDir: persistent,
      args: launchArgs(!profileHasWindowState(persistent)),
    });
  } catch {
    // Profile locked (another window still open) or unusable: use a throwaway one.
    scratch = await mkdtemp(join(tmpdir(), "herald-apply-"));
    try {
      // Scratch profiles are always fresh — place beside the app.
      browser = await launch({
        ...baseOptions,
        userDataDir: scratch,
        args: launchArgs(true),
      });
    } catch (err) {
      await rm(scratch, { recursive: true, force: true }).catch(() => {});
      throw new Error(`Couldn't open a browser window: ${err?.message || err}`);
    }
  }

  const pages = await browser.pages();
  const page = pages[0] ?? (await browser.newPage());
  let closed = false;
  const listeners = [];
  const fire = () => {
    for (const cb of listeners) {
      try {
        cb();
      } catch {
        /* ignore */
      }
    }
  };
  browser.on("disconnected", fire);
  page.on("close", fire);

  return {
    page,
    bin,
    onClosed(cb) {
      listeners.push(cb);
    },
    async close() {
      if (closed) return;
      closed = true;
      listeners.length = 0;
      await browser.close().catch(() => {});
      if (scratch) await rm(scratch, { recursive: true, force: true }).catch(() => {});
    },
  };
}
