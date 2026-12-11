import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fit, fitDocument, pageCapacityPx, planDrops } from "../cv-fit.mjs";
import { normalizeMaster } from "../cv-master.mjs";
import { normalizeRecipe } from "../cv-recipe.mjs";
import { LEVELS, composeDoc } from "../cv-render.mjs";

const bullets = (prefix, n) => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, text: `${prefix} bullet ${i}` }));

const master = normalizeMaster({
  summary: "Summary text",
  experience: [
    { id: "x0", company: "New", role: "Dev", bullets: bullets("n", 5) },
    { id: "x1", company: "Mid", role: "Dev", bullets: bullets("m", 4) },
    { id: "x2", company: "Old", role: "Dev", bullets: bullets("o", 4) },
  ],
  projects: [{ id: "p0", name: "P0", bullets: bullets("pa", 3) }, { id: "p1", name: "P1", bullets: bullets("pb", 2) }],
  education: [{ id: "d0", school: "Uni", degree: "BS" }],
  skills: [{ id: "s0", category: "Langs", items: ["Go"] }],
  certifications: [{ id: "c0", title: "Cert" }],
  awards: [{ id: "a0", title: "Award" }],
});
const doc = composeDoc({ profile: { firstName: "A", lastName: "B" }, master, recipe: normalizeRecipe({}) });

describe("planDrops", () => {
  const plan = planDrops(doc);
  const ids = plan.map((u) => u.id);

  it("never offers an experience entry's first bullet, education, skills or whole jobs", () => {
    for (const protectedId of ["n0", "m0", "o0", "x0", "x1", "x2", "d0", "s0"]) {
      assert.ok(!ids.includes(protectedId), `${protectedId} must be protected`);
    }
  });

  it("gives up side sections first, the summary last", () => {
    assert.ok(ids.indexOf("a0") < ids.indexOf("c0"));
    assert.ok(ids.indexOf("c0") < ids.indexOf("n4"));
    assert.equal(ids.at(-1), "summary");
  });

  it("trims deep bullets of older roles before shallow bullets of the newest", () => {
    assert.ok(ids.indexOf("o3") < ids.indexOf("n1"));
    assert.ok(ids.indexOf("n4") < ids.indexOf("n1"));
  });

  it("respects pinned units and relevance", () => {
    assert.ok(!planDrops(doc, { pinned: ["a0", "summary"] }).some((u) => u.id === "a0" || u.id === "summary"));
    const rel = planDrops(doc, { relevance: { n1: 0, n4: 1 } }).map((u) => u.id);
    assert.ok(rel.indexOf("n1") < rel.indexOf("n4"));
  });
});

/** A fake page: height shrinks with density and with each unit hidden. */
function fakeMeasure({ base, perDrop, perLevel }) {
  const calls = [];
  const measure = ({ level, dropCount }) => {
    calls.push([level, dropCount]);
    return base - level * perLevel - dropCount * perDrop;
  };
  return { measure, calls };
}
const cap = (level) => 1000 - level * 40; // a roomier page at lower density, like margins

describe("fit", () => {
  const common = { capacityAt: cap, dropCount: 10, levelCount: 5, safety: 1 };

  it("picks the most comfortable level when everything fits", async () => {
    const { measure } = fakeMeasure({ base: 700, perDrop: 50, perLevel: 20 });
    const r = await fit({ ...common, measure });
    assert.deepEqual([r.fits, r.level, r.dropCount], [true, 0, 0]);
    assert.ok(r.fill > 0.6 && r.fill < 0.8);
  });

  it("tightens density before it removes anything", async () => {
    // The overflow shrinks by 20px a level, so level 2 is the first that fits.
    const { measure } = fakeMeasure({ base: 1030, perDrop: 50, perLevel: 60 });
    const r = await fit({ ...common, measure });
    assert.equal(r.fits, true);
    assert.equal(r.dropCount, 0);
    assert.ok(r.level > 0);
    assert.ok(measure({ level: r.level, dropCount: 0 }) <= cap(r.level));
    if (r.level > 0) assert.ok(measure({ level: r.level - 1, dropCount: 0 }) > cap(r.level - 1));
  });

  it("removes the fewest units that make it fit at the tightest level, then relaxes", async () => {
    const { measure } = fakeMeasure({ base: 1400, perDrop: 50, perLevel: 20 });
    const r = await fit({ ...common, measure });
    assert.equal(r.fits, true);
    // At the last level (4): 1400-80=1320, cap 840 -> need ceil(480/50)=10 drops.
    assert.equal(r.dropCount, 10);
    const lessDrops = measure({ level: 4, dropCount: r.dropCount - 1 });
    assert.ok(lessDrops > cap(4));
  });

  it("uses few measurements (binary search, not one per unit)", async () => {
    const { measure, calls } = fakeMeasure({ base: 1200, perDrop: 10, perLevel: 20 });
    const r = await fit({ ...common, dropCount: 200, measure });
    assert.equal(r.fits, true);
    assert.ok(calls.length < 25, `took ${calls.length} measurements`);
    assert.equal(r.measurements, new Set(calls.map((c) => c.join(":"))).size);
  });

  it("reports honestly when even removing everything cannot fit", async () => {
    const { measure } = fakeMeasure({ base: 5000, perDrop: 10, perLevel: 20 });
    const r = await fit({ ...common, measure });
    assert.deepEqual([r.fits, r.level, r.dropCount], [false, 4, 10]);
  });

  it("does not trim when trimming is off", async () => {
    const { measure } = fakeMeasure({ base: 1400, perDrop: 50, perLevel: 20 });
    const r = await fit({ ...common, measure, allowDrops: false });
    assert.deepEqual([r.fits, r.dropCount], [false, 0]);
  });

  it("treats no page limit as always fitting at the roomiest level", async () => {
    const { measure } = fakeMeasure({ base: 99999, perDrop: 1, perLevel: 1 });
    const r = await fit({ ...common, measure, maxPages: 0 });
    assert.deepEqual([r.fits, r.level, r.dropCount], [true, 0, 0]);
  });

  it("scales the budget with the page limit", async () => {
    const { measure } = fakeMeasure({ base: 1600, perDrop: 50, perLevel: 20 });
    const one = await fit({ ...common, measure });
    const two = await fit({ ...common, measure, maxPages: 2 });
    assert.ok(one.dropCount > two.dropCount);
    assert.equal(two.dropCount, 0);
  });
});

describe("fitDocument", () => {
  it("feeds the measurer real (level, hidden) states and reports what was removed", async () => {
    const seen = [];
    const res = await fitDocument({
      doc,
      maxPages: 1,
      // Over by ~200px at the roomiest level; every hidden unit gives back 40px.
      measure: ({ level, hidden }) => {
        seen.push({ level, hidden });
        return 1100 - hidden.length * 40 - level * 10;
      },
    });
    assert.equal(res.fits, true);
    assert.equal(res.hidden.length, res.dropCount);
    assert.ok(res.dropped.length <= res.hidden.length);
    assert.ok(seen.every((s) => Array.isArray(s.hidden) && s.level >= 0 && s.level < LEVELS.length));
    // Removed units come off the front of the plan, in plan order.
    assert.deepEqual(res.hidden, planDrops(doc).slice(0, res.dropCount).map((u) => u.id));
  });

  it("does not list bullets whose whole entry was removed", async () => {
    const res = await fitDocument({ doc, maxPages: 1, measure: ({ hidden }) => 4000 - hidden.length * 100 });
    assert.equal(res.fits, false);
    const ids = res.dropped.map((u) => u.id);
    assert.ok(ids.includes("p0") && ids.includes("p1"));
    assert.ok(!ids.includes("pa1") && !ids.includes("pb1"));
    // Bullets of jobs that stay are still reported individually.
    assert.ok(ids.includes("n4"));
  });
});

describe("pageCapacityPx", () => {
  it("is the printable height at each level", () => {
    assert.equal(Math.round(pageCapacityPx("letter", 0)), Math.round((11 - 1.4) * 96));
    assert.ok(pageCapacityPx("a4", 0) > pageCapacityPx("letter", 0));
    assert.ok(pageCapacityPx("letter", 4) > pageCapacityPx("letter", 0));
  });
});
