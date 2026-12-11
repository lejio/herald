#!/usr/bin/env node
/**
 * OS scheduler entrypoint: run due Project X scan schedules.
 * Install via launchd/cron pointing at: node scripts/run-due-schedules.mjs
 */
import { ensureDataLayout } from "../bridge/paths.mjs";
import { openDatabase } from "../bridge/db.mjs";
import { runDueSchedules } from "../bridge/schedules.mjs";

await ensureDataLayout();
await openDatabase();
const result = await runDueSchedules({
  onLine: (stream, line) => {
    console.log(`[${stream}] ${line}`);
  },
});
console.log(JSON.stringify(result));
process.exit(0);
