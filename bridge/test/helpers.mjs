import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetDatabaseForTests } from "../db.mjs";

/**
 * Point HERALD_DATA / HERALD_DB at a fresh temp dir and reset the DB singleton.
 * @returns {Promise<{ dataRoot: string, dbPath: string, cleanup: () => Promise<void> }>}
 */
export async function withTempDataRoot() {
  resetDatabaseForTests();
  const dataRoot = await mkdtemp(join(tmpdir(), "herald-test-"));
  const dbFile = join(dataRoot, "herald.sqlite");
  process.env.HERALD_DATA = dataRoot;
  process.env.CAREER_OPS_ROOT = dataRoot;
  process.env.HERALD_DB = dbFile;
  delete process.env.PROJECT_X_DATA;
  delete process.env.PROJECT_X_DB;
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
