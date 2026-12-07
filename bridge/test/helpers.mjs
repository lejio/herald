import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetDatabaseForTests } from "../db.mjs";

/**
 * Point PROJECT_X_DATA / PROJECT_X_DB at a fresh temp dir and reset the DB singleton.
 * @returns {Promise<{ dataRoot: string, dbPath: string, cleanup: () => Promise<void> }>}
 */
export async function withTempDataRoot() {
  resetDatabaseForTests();
  const dataRoot = await mkdtemp(join(tmpdir(), "project-x-test-"));
  const dbFile = join(dataRoot, "project-x.sqlite");
  process.env.PROJECT_X_DATA = dataRoot;
  process.env.CAREER_OPS_ROOT = dataRoot;
  process.env.PROJECT_X_DB = dbFile;
  delete process.env.CAREER_OPS_PORTALS;
  delete process.env.CAREER_OPS_PIPELINE;

  return {
    dataRoot,
    dbPath: dbFile,
    async cleanup() {
      resetDatabaseForTests();
      await rm(dataRoot, { recursive: true, force: true });
    },
  };
}
