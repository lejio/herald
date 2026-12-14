#!/usr/bin/env node
/**
 * Prepare src-tauri/resources/runtime for Herald macOS packaging.
 * Copies bridge + career-ops vendor trees and installs production Node deps.
 */
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "src-tauri", "resources", "runtime");

function copyDir(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, dereference: true });
}

console.log("Herald: preparing bundle runtime at", dest);
rmSync(dest, { recursive: true, force: true });
mkdirSync(dest, { recursive: true });

copyDir(join(root, "bridge"), join(dest, "bridge"));
copyDir(join(root, "vendor", "career-ops"), join(dest, "vendor", "career-ops"));
copyDir(join(root, "vendor", "career-ops-overlay"), join(dest, "vendor", "career-ops-overlay"));
cpSync(join(root, "package.json"), join(dest, "package.json"));
if (existsSync(join(root, "package-lock.json"))) {
  cpSync(join(root, "package-lock.json"), join(dest, "package-lock.json"));
}

console.log("Herald: npm ci --omit=dev in runtime…");
const npm = spawnSync("npm", ["ci", "--omit=dev"], {
  cwd: dest,
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (npm.status !== 0) {
  console.warn("Herald: npm ci failed; falling back to npm install --omit=dev");
  const install = spawnSync("npm", ["install", "--omit=dev"], {
    cwd: dest,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (install.status !== 0) {
    console.error("Herald: failed to install production dependencies for the bundle");
    process.exit(install.status || 1);
  }
}

console.log("Herald: runtime bundle ready");
