import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import {
  emptyMaster,
  isMasterEmpty,
  masterRev,
  normalizeMaster,
  readMaster,
  removeMaster,
  seedMasterFromProfile,
  writeMaster,
} from "../cv-master.mjs";

let root;
let prev;

beforeEach(async () => {
  prev = process.env.PROJECT_X_DATA;
  root = await mkdtemp(join(tmpdir(), "px-master-"));
  process.env.PROJECT_X_DATA = root;
  delete process.env.CAREER_OPS_ROOT;
});

afterEach(async () => {
  if (prev === undefined) delete process.env.PROJECT_X_DATA;
  else process.env.PROJECT_X_DATA = prev;
  await rm(root, { recursive: true, force: true });
});

describe("normalizeMaster", () => {
  it("turns junk into an empty master", () => {
    for (const bad of [null, undefined, "x", 4, [], {}]) {
      assert.deepEqual(normalizeMaster(bad), emptyMaster());
    }
  });

  it("keeps ids unique, mints missing ones, and drops empty rows", () => {
    const m = normalizeMaster({
      experience: [
        { id: "same", company: "Acme", role: "Dev", bullets: ["Did a thing", { id: "same", text: "Another" }, "", "  "] },
        { id: "same", company: "Globex", bullets: [] },
        { company: "", role: "", bullets: [] },
      ],
    });
    assert.equal(m.experience.length, 2);
    const ids = [m.experience[0].id, m.experience[1].id, ...m.experience[0].bullets.map((b) => b.id)];
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(m.experience[0].id, "same");
    assert.deepEqual(m.experience[0].bullets.map((b) => b.text), ["Did a thing", "Another"]);
  });

  it("never lets a client claim the reserved summary id", () => {
    const m = normalizeMaster({ experience: [{ id: "summary", company: "Acme" }] });
    assert.notEqual(m.experience[0].id, "summary");
  });

  it("accepts skill items as a comma list and trims everything", () => {
    const m = normalizeMaster({ skills: [{ category: " Languages ", items: "Go,  Rust ,, SQL" }, { category: "Empty", items: [] }] });
    assert.deepEqual(m.skills.map((s) => [s.category, s.items]), [["Languages", ["Go", "Rust", "SQL"]]]);
  });

  it("clamps lengths and counts", () => {
    const m = normalizeMaster({
      summary: "x".repeat(5000),
      experience: Array.from({ length: 80 }, (_, i) => ({ company: `C${i}`, bullets: Array.from({ length: 40 }, () => "y".repeat(900)) })),
    });
    assert.equal(m.summary.length, 1200);
    assert.equal(m.experience.length, 30);
    assert.equal(m.experience[0].bullets.length, 20);
    assert.equal(m.experience[0].bullets[0].text.length, 500);
  });

  it("is idempotent", () => {
    const once = normalizeMaster({ summary: "Hi", experience: [{ company: "A", bullets: ["b"] }], awards: [{ title: "T" }] });
    assert.deepEqual(normalizeMaster(once), once);
  });
});

describe("masterRev", () => {
  it("changes with facts but not with the save timestamp", () => {
    const a = normalizeMaster({ summary: "One", experience: [{ id: "x1", company: "A" }] });
    const b = { ...a, updatedAt: "2030-01-01T00:00:00Z" };
    assert.equal(masterRev(a), masterRev(b));
    assert.notEqual(masterRev(a), masterRev({ ...a, summary: "Two" }));
  });
});

describe("seed and storage", () => {
  it("seeds from the profile without inventing anything", () => {
    const seed = seedMasterFromProfile({
      headline: "Engineer",
      bio: "Builds things.",
      background: {
        currentTitle: "SWE",
        currentCompany: "Acme",
        skills: ["Go", "SQL"],
        education: [{ school: "MIT", degree: "B.S.", field: "CS", graduation: "2024-05", gpa: "3.9" }],
      },
    });
    assert.equal(seed.headline, "Engineer");
    assert.equal(seed.summary, "Builds things.");
    assert.equal(seed.experience[0].company, "Acme");
    assert.equal(seed.experience[0].current, true);
    assert.deepEqual(seed.experience[0].bullets, []);
    assert.equal(seed.education[0].school, "MIT");
    assert.deepEqual(seed.skills[0].items, ["Go", "SQL"]);
    assert.equal(isMasterEmpty(seedMasterFromProfile({})), true);
  });

  it("reads nothing before the first save, then round-trips", async () => {
    assert.deepEqual(await readMaster(), { master: emptyMaster(), exists: false });
    const saved = await writeMaster({ summary: "Hello", experience: [{ company: "Acme", bullets: ["Shipped it"] }] });
    assert.ok(saved.updatedAt);
    const { master, exists } = await readMaster();
    assert.equal(exists, true);
    assert.deepEqual(master, saved);
    await removeMaster();
    assert.equal((await readMaster()).exists, false);
  });

  it("survives a corrupt file", async () => {
    await writeMaster({ summary: "ok" });
    const { writeFile } = await import("node:fs/promises");
    await writeFile(join(root, "data", "cv-master.json"), "{nope");
    assert.equal((await readMaster()).exists, false);
  });
});
