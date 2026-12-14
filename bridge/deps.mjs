/**
 * Environment / dependency probes for Herald first-run and Settings.
 * Checks only — never installs software.
 */

import { existsSync } from "node:fs";
import { access, constants as fsConstants } from "node:fs/promises";
import { join } from "node:path";
import { appRoot, codeRoot, envFirst } from "./paths.mjs";
import { findBrowserBin } from "./visible-browser.mjs";
import { resolveObscuraBin } from "./obscura-browser.mjs";

const MIN_NODE_MAJOR = 22;
const MIN_NODE_MINOR_FOR_22 = 13;

/** @returns {{ ok: boolean, version: string, detail: string }} */
export function checkNodeVersion(version = process.versions.node) {
  const parts = String(version).split(".").map((n) => Number(n));
  const major = parts[0] || 0;
  const minor = parts[1] || 0;
  const ok =
    major > MIN_NODE_MAJOR ||
    (major === MIN_NODE_MAJOR && minor >= MIN_NODE_MINOR_FOR_22) ||
    major >= 23;
  return {
    id: "node",
    label: "Node.js",
    severity: "required",
    ok,
    version,
    detail: ok
      ? `Node ${version}`
      : `Need Node.js ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR_FOR_22}+ (or 23.4+). Found ${version}.`,
    installUrl: "https://nodejs.org/",
  };
}

/** @returns {Promise<object>} */
export async function checkBrowser() {
  const bin = findBrowserBin();
  return {
    id: "browser",
    label: "Chrome / Chromium browser",
    severity: "recommended",
    ok: Boolean(bin),
    path: bin || null,
    detail: bin
      ? `Found ${bin}`
      : "No Chrome, Brave, Edge, Arc, or Chromium found. Needed for Apply and CV PDFs. Set HERALD_BROWSER_BIN or PROJECT_X_BROWSER_BIN to override.",
    installUrl: "https://www.google.com/chrome/",
  };
}

/** @returns {object} */
export function checkCareerOps() {
  const root = codeRoot();
  const scan = join(root, "scan.mjs");
  const ok = existsSync(scan);
  return {
    id: "careerOps",
    label: "Job scanner",
    severity: "required",
    ok,
    path: ok ? root : null,
    detail: ok
      ? `Scanner at ${root}`
      : "Career Ops scanner missing (vendor/career-ops). Run npm run setup:career-ops or reinstall Herald.",
  };
}

/** @returns {Promise<object>} */
export async function checkObscura() {
  const bin = resolveObscuraBin();
  let executable = false;
  if (existsSync(bin)) {
    try {
      await access(bin, fsConstants.X_OK);
      executable = true;
    } catch {
      executable = false;
    }
  }
  return {
    id: "obscura",
    label: "Obscura (optional)",
    severity: "optional",
    ok: executable,
    path: executable ? bin : bin,
    detail: executable
      ? `Obscura at ${bin}`
      : "Obscura not found. Only needed for Reverse ATS liveness / some apply paths. Set HERALD_OBSCURA_BIN or PROJECT_X_OBSCURA_BIN.",
  };
}

/**
 * Full dependency report for health / onboarding / Settings.
 * @returns {Promise<{ ok: boolean, checks: object[], product: string, appRoot: string }>}
 */
export async function probeEnvironment() {
  const checks = [
    checkNodeVersion(),
    await checkBrowser(),
    checkCareerOps(),
    await checkObscura(),
  ];
  const hardFail = checks.some((c) => c.severity === "required" && !c.ok);
  return {
    ok: !hardFail,
    product: "Herald",
    appRoot,
    checks,
  };
}

/** Resolve browser bin with Herald env alias. */
export function browserBinEnv() {
  return envFirst("HERALD_BROWSER_BIN", "PROJECT_X_BROWSER_BIN");
}
