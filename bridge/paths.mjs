import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const bridgeDir = dirname(fileURLToPath(import.meta.url));
export const appRoot = resolve(bridgeDir, "..");
export const workspaceRoot = resolve(appRoot, "..");

/** Project X patches / modes applied onto the pinned career-ops checkout. */
export function overlayRoot() {
  return resolve(appRoot, "vendor", "career-ops-overlay");
}

/**
 * Prefer vendored submodule, then sibling career-ops-ref (legacy workspace layout).
 * CAREER_OPS_CODE_ROOT always wins when set.
 */
export function codeRoot() {
  if (process.env.CAREER_OPS_CODE_ROOT) {
    return resolve(process.env.CAREER_OPS_CODE_ROOT);
  }
  const vendored = join(appRoot, "vendor", "career-ops");
  if (existsSync(join(vendored, "scan.mjs"))) {
    return resolve(vendored);
  }
  return resolve(join(workspaceRoot, "career-ops-ref"));
}

/**
 * Resolve a file that may live in the PX overlay and/or the career-ops checkout.
 * Overlay wins when present (keeps upstream tree clean until sync copies files).
 */
export function resolveCodeOrOverlay(...relParts) {
  const overlayPath = join(overlayRoot(), ...relParts);
  if (existsSync(overlayPath)) return overlayPath;
  return join(codeRoot(), ...relParts);
}

export function dataRoot() {
  return resolve(
    process.env.CAREER_OPS_ROOT ||
      process.env.PROJECT_X_DATA ||
      join(workspaceRoot, "project-x-data"),
  );
}

export function dbPath() {
  return (
    process.env.PROJECT_X_DB || join(dataRoot(), "project-x.sqlite")
  );
}

export function portalsPath() {
  return (
    process.env.CAREER_OPS_PORTALS || join(dataRoot(), "portals.yml")
  );
}

export function pipelinePath() {
  return (
    process.env.CAREER_OPS_PIPELINE ||
    join(dataRoot(), "data", "pipeline.md")
  );
}

export function scanRunsPath() {
  return join(dataRoot(), "data", "scan-runs.tsv");
}

export function scanHistoryPath() {
  return (
    process.env.CAREER_OPS_SCAN_HISTORY ||
    join(dataRoot(), "data", "scan-history.tsv")
  );
}

export function portalHealthPath() {
  return join(dataRoot(), "data", "portal-health.tsv");
}

export async function ensureDataLayout() {
  const root = dataRoot();
  await mkdir(join(root, "data"), { recursive: true });

  // Open/migrate SQLite (creates DB, imports YAML/TSV once, clears inbox).
  const { openDatabase, dbInfo, exportPortalsYaml, exportPipelineMarkdown } =
    await import("./db.mjs");
  await openDatabase();

  // Ensure scanner-facing stubs exist even on a fresh install.
  const portals = portalsPath();
  const pipeline = pipelinePath();
  if (!existsSync(portals)) {
    await exportPortalsYaml();
  }
  if (!existsSync(pipeline)) {
    await exportPipelineMarkdown();
  }

  // Empty TSV stubs for the scanner if missing.
  for (const file of [scanRunsPath(), scanHistoryPath(), portalHealthPath()]) {
    if (!existsSync(file)) {
      await writeFile(file, "", "utf8");
    }
  }

  return {
    codeRoot: codeRoot(),
    overlayRoot: overlayRoot(),
    dataRoot: root,
    db: dbPath(),
    portals,
    pipeline,
    ...dbInfo(),
  };
}
