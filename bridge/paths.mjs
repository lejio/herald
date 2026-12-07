import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const bridgeDir = dirname(fileURLToPath(import.meta.url));
export const appRoot = resolve(bridgeDir, "..");
export const workspaceRoot = resolve(appRoot, "..");

export function codeRoot() {
  return resolve(
    process.env.CAREER_OPS_CODE_ROOT || join(workspaceRoot, "career-ops-ref"),
  );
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
    dataRoot: root,
    db: dbPath(),
    portals,
    pipeline,
    ...dbInfo(),
  };
}
