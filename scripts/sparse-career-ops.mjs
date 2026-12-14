#!/usr/bin/env node
/**
 * Enable sparse-checkout on vendor/career-ops, excluding non-runtime trees.
 * Keeps providers/, lib/, plugins/, templates/, modes/, scan entrypoints, and
 * web/src/lib/core (logos). Does NOT shrink to the handful of named scripts.
 *
 *   node scripts/sparse-career-ops.mjs
 *   node scripts/sparse-career-ops.mjs --disable
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const subPath = join(appRoot, "vendor", "career-ops");
const disable = process.argv.includes("--disable");

function run(args) {
  console.log(`$ git ${args.join(" ")}`);
  const r = spawnSync("git", args, {
    cwd: subPath,
    stdio: "inherit",
    env: process.env,
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function resolveGitDir() {
  const marker = join(subPath, ".git");
  if (!existsSync(marker)) {
    console.error(`Missing submodule at ${subPath}`);
    process.exit(1);
  }
  try {
    const raw = readFileSync(marker, "utf8");
    if (raw.startsWith("gitdir:")) {
      return resolve(subPath, raw.slice("gitdir:".length).trim());
    }
  } catch {
    /* directory form */
  }
  return marker;
}

if (!existsSync(join(subPath, "scan.mjs")) && !existsSync(join(subPath, ".git"))) {
  console.error(`Missing submodule at ${subPath}`);
  process.exit(1);
}

if (disable) {
  run(["sparse-checkout", "disable"]);
  console.log("sparse-checkout disabled");
  process.exit(0);
}

const gitDir = resolveGitDir();
mkdirSync(join(gitDir, "info"), { recursive: true });

// Non-cone patterns: keep runtime, drop heavy non-scanner trees.
const patterns = `# Project X sparse-checkout — scanner runtime only (not file-level entrypoints)
/*
!/tests/
!/docs/
!/dashboard/
!/employers/
!/evals/
!/claude-directory/
!/cursor-directory/
!/agents/
!/windsurf-directory/
!/gemini-directory/
!/opencode-directory/
!/web/
/web/src/
/web/src/lib/
/web/src/lib/core/
`;

writeFileSync(join(gitDir, "info", "sparse-checkout"), patterns, "utf8");
run(["config", "core.sparseCheckout", "true"]);
run(["config", "core.sparseCheckoutCone", "false"]);
run(["read-tree", "-mu", "HEAD"]);

console.log(
  "sparse-checkout applied (exclusions: tests, docs, most of web, employer dumps)",
);
