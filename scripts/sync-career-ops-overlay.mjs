#!/usr/bin/env node
/**
 * Copy Project X overlay files onto the pinned career-ops checkout (codeRoot).
 *
 * Overlay lives in vendor/career-ops-overlay/ and is the source of truth for:
 *   - modes/px-fit.md (PX-only slim fit mode)
 *   - modes/oferta.md (PX work-auth / EAD wording)
 *   - openai-eval.mjs (--mode-file / slim fit support)
 *
 * Usage:
 *   node scripts/sync-career-ops-overlay.mjs
 *   node scripts/sync-career-ops-overlay.mjs --dry-run
 *   CAREER_OPS_CODE_ROOT=/path/to/career-ops node scripts/sync-career-ops-overlay.mjs
 */
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = fileURLToPath(new URL("..", import.meta.url));

async function loadPaths() {
  // Import after env can be set by caller.
  return import(join(appRoot, "bridge", "paths.mjs"));
}

const OVERLAY_FILES = [
  "modes/px-fit.md",
  "modes/oferta.md",
  "openai-eval.mjs",
];

const dryRun = process.argv.includes("--dry-run");

const { codeRoot, overlayRoot } = await loadPaths();
const code = codeRoot();
const overlay = overlayRoot();

if (!existsSync(join(code, "scan.mjs"))) {
  console.error(
    `career-ops checkout missing scan.mjs at ${code}\n` +
      `Run: git submodule update --init vendor/career-ops\n` +
      `Or set CAREER_OPS_CODE_ROOT to a career-ops clone.`,
  );
  process.exit(1);
}

if (!existsSync(overlay)) {
  console.error(`Overlay missing: ${overlay}`);
  process.exit(1);
}

const copied = [];
for (const rel of OVERLAY_FILES) {
  const src = join(overlay, rel);
  const dest = join(code, rel);
  if (!existsSync(src)) {
    console.error(`Missing overlay file: ${src}`);
    process.exit(1);
  }
  if (dryRun) {
    console.log(`would copy ${rel} → ${relative(appRoot, dest)}`);
    copied.push(rel);
    continue;
  }
  await mkdir(dirname(dest), { recursive: true });
  await copyFile(src, dest);
  copied.push(rel);
}

const pinSrc = join(appRoot, "vendor", "CAREER_OPS_PINNED_COMMIT.txt");
const pinDest = join(code, "PROJECT_X_PINNED_COMMIT.txt");
if (existsSync(pinSrc) && !dryRun) {
  await copyFile(pinSrc, pinDest);
  copied.push("PROJECT_X_PINNED_COMMIT.txt");
}

const readme = `# Project X overlay (generated)

These files were copied from \`vendor/career-ops-overlay\` by
\`npm run sync:career-ops\`. Do not edit them here — edit the overlay and re-sync.

Pinned commit: see PROJECT_X_PINNED_COMMIT.txt / vendor/CAREER_OPS_PINNED_COMMIT.txt
`;
if (!dryRun) {
  await writeFile(join(code, "README.PROJECT_X.md"), readme, "utf8");
}

console.log(
  dryRun
    ? `Dry run: ${copied.length} overlay file(s) for ${code}`
    : `Synced ${copied.length} overlay file(s) → ${code}`,
);
for (const rel of copied) console.log(`  - ${rel}`);

// Touch stamp for tooling
if (!dryRun) {
  const stamp = {
    syncedAt: new Date().toISOString(),
    codeRoot: code,
    files: OVERLAY_FILES,
  };
  await writeFile(
    join(overlay, ".last-sync.json"),
    `${JSON.stringify(stamp, null, 2)}\n`,
    "utf8",
  );
}
