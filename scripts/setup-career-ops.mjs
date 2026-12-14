#!/usr/bin/env node
/**
 * Init/update the career-ops submodule, install its deps, apply PX overlay,
 * optionally enable sparse-checkout exclusions.
 *
 *   node scripts/setup-career-ops.mjs
 *   node scripts/setup-career-ops.mjs --sparse
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const sparse = process.argv.includes("--sparse");
const subPath = join(appRoot, "vendor", "career-ops");

function run(cmd, args, opts = {}) {
  console.log(`$ ${cmd} ${args.join(" ")}`);
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd || appRoot,
    stdio: "inherit",
    shell: false,
    env: process.env,
  });
  if (r.status !== 0) {
    process.exit(r.status ?? 1);
  }
}

run("git", ["submodule", "update", "--init", "--depth", "1", "vendor/career-ops"]);

if (!existsSync(join(subPath, "scan.mjs"))) {
  console.error("vendor/career-ops missing after submodule update");
  process.exit(1);
}

const pinPath = join(appRoot, "vendor", "CAREER_OPS_PINNED_COMMIT.txt");
if (existsSync(pinPath)) {
  const pin = readFileSync(pinPath, "utf8").trim().split(/\s+/)[0];
  if (pin && /^[0-9a-f]{7,40}$/i.test(pin)) {
    run("git", ["fetch", "--depth", "1", "origin", pin], { cwd: subPath });
    run("git", ["checkout", "--detach", pin], { cwd: subPath });
  }
}

if (sparse) {
  run("node", [join(appRoot, "scripts", "sparse-career-ops.mjs")]);
}

if (!existsSync(join(subPath, "node_modules"))) {
  run("npm", ["install"], { cwd: subPath });
} else {
  console.log("vendor/career-ops/node_modules already present");
}

run("node", [join(appRoot, "scripts", "sync-career-ops-overlay.mjs")]);
console.log("career-ops setup complete.");
