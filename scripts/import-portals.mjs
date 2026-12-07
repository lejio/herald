#!/usr/bin/env node
/**
 * Import stock career-ops-ref portals seed + personal filters into project-x-data.
 *
 * Usage:
 *   node scripts/import-portals.mjs
 *   node scripts/import-portals.mjs --seed /path/to/portals.example.yml
 *   node scripts/import-portals.mjs --filters /path/to/career-ops-data/portals.yml
 */
import { importPortalsCatalog } from "../bridge/portals.mjs";

function argValue(flag) {
  const i = process.argv.indexOf(flag);
  if (i < 0) return undefined;
  return process.argv[i + 1];
}

const result = await importPortalsCatalog({
  seedPath: argValue("--seed"),
  filtersPath: argValue("--filters"),
  backup: !process.argv.includes("--no-backup"),
});

const { counts, import: meta } = result;
console.log("Imported portals catalog");
console.log(`  seed:    ${meta.seedPath}`);
console.log(`  filters: ${meta.filtersPath || "(none — seed title_filter kept if present)"}`);
console.log(`  backup:  ${meta.backup || "(none)"}`);
console.log(
  `  companies: ${counts.tracked_companies.enabled}/${counts.tracked_companies.total} enabled`,
);
console.log(
  `  boards:    ${counts.job_boards.enabled}/${counts.job_boards.total} enabled`,
);
console.log(`  data:     ${meta.dataRoot}`);
