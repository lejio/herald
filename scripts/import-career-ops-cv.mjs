#!/usr/bin/env node
/**
 * Import a career-ops `cv.md` as the master CV.
 *
 * Usage:
 *   node scripts/import-career-ops-cv.mjs                       # ../career-ops-data/cv.md
 *   node scripts/import-career-ops-cv.mjs /path/to/cv.md
 *   node scripts/import-career-ops-cv.mjs --dry-run             # show, write nothing
 *   node scripts/import-career-ops-cv.mjs --force               # replace an existing master
 *
 * Writes `<data>/data/cv-master.json` (the same data dir the bridge uses). An
 * existing master is backed up next to it first.
 */
import { copyFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCareerOpsCv } from "../bridge/cv-markdown.mjs";
import { isMasterEmpty, masterPath, readMaster, writeMaster } from "../bridge/cv-master.mjs";

const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const file = resolve(args.find((a) => !a.startsWith("--")) ?? fileURLToPath(new URL("../../career-ops-data/cv.md", import.meta.url)));

const { master, skipped, contact, counts } = parseCareerOpsCv(await readFile(file, "utf8"));

console.log(`Read ${file}`);
console.log(
  `  ${counts.experience} roles (${counts.bullets} bullets), ${counts.education} education, ${counts.skills} skill groups, ${counts.projects} projects, ${counts.awards ?? 0} awards/activities`,
);
if (skipped.length) console.log(`  Not imported (no place for them in the master CV): ${skipped.join(", ")}`);
if (contact.email) console.log(`  Contact lives in Profile, not the master: ${[contact.email, ...contact.links].join(", ")}`);

if (flag("--dry-run")) {
  console.log("\nDry run, nothing written.");
  process.exit(0);
}

const existing = await readMaster();
if (existing.exists && !isMasterEmpty(existing.master)) {
  if (!flag("--force")) {
    console.error(`\nA master CV already exists at ${masterPath()}. Re-run with --force to replace it (it will be backed up).`);
    process.exit(1);
  }
  const backup = `${masterPath()}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  await copyFile(masterPath(), backup);
  console.log(`  Backed up the old master to ${backup}`);
}

if (!master.headline) master.headline = "Software engineer";
await writeMaster(master);
console.log(`\nSaved master CV to ${masterPath()}`);
