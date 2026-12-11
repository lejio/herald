import assert from "node:assert/strict";
import { after, describe, it } from "node:test";

import { closeCvBrowser, renderCvPdf } from "../cv-pdf.mjs";
import { normalizeMaster } from "../cv-master.mjs";
import { normalizeRecipe } from "../cv-recipe.mjs";
import { composeDoc } from "../cv-render.mjs";
import { findBrowserBin } from "../visible-browser.mjs";

const hasChrome = Boolean(findBrowserBin());
const skip = hasChrome ? false : "no Chrome-compatible browser installed";

const bullet = (i) =>
  `Delivered feature ${i} that cut latency by ${i * 3}% across ${i + 2} services, partnering with design and product to ship on a tight quarterly schedule and document the rollout.`;
const job = (name, n) => ({ company: name, role: "Engineer", start: "2020-01", end: "2022-03", bullets: Array.from({ length: n }, (_, i) => bullet(i + 1)) });

const profile = { firstName: "Ada", lastName: "Lovelace", email: "ada@example.com" };
const heavy = normalizeMaster({
  summary: "Engineer with six years building data products and developer tools.",
  experience: [job("Acme", 6), job("Globex", 6), job("Initech", 5), job("Umbrella", 5)],
  projects: [{ name: "Proj", tech: "Go", bullets: [bullet(1), bullet(2)] }],
  education: [{ school: "State University", degree: "B.S.", graduation: "2019-05" }],
  skills: [{ category: "Languages", items: ["Python", "Go"] }],
  certifications: [{ title: "CKA", org: "CNCF", year: "2022" }],
  awards: [{ title: "Dean's list" }],
});
const light = normalizeMaster({ summary: "Short.", experience: [job("Acme", 2)], education: [{ school: "SU", degree: "B.S." }] });

const render = (master, recipe) => renderCvPdf(composeDoc({ profile, master, recipe: normalizeRecipe(recipe, profile) }), { maxPages: normalizeRecipe(recipe, profile).maxPages });

after(() => closeCvBrowser());

describe("renderCvPdf (real Chrome)", { skip }, () => {
  it("squeezes an overlong CV onto one page by default and says what it cut", async () => {
    const { pdf, report } = await render(heavy, {});
    assert.equal(report.pages, 1);
    assert.equal(report.fits, true);
    assert.equal(report.maxPages, 1);
    assert.ok(report.dropped.length > 0, "this CV cannot fit without trimming");
    assert.ok(report.fill >= 85 && report.fill <= 100, `fill was ${report.fill}%`);
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  });

  it("keeps everything and stays comfortable when it already fits", async () => {
    const { report } = await render(light, {});
    assert.equal(report.pages, 1);
    assert.deepEqual(report.dropped, []);
    assert.equal(report.level, 0);
    assert.ok(report.fill < 70);
  });

  it("honours a two-page budget by trimming less", async () => {
    const one = (await render(heavy, { maxPages: 1 })).report;
    const two = (await render(heavy, { maxPages: 2 })).report;
    assert.ok(two.pages <= 2);
    assert.ok(two.dropped.length < one.dropped.length);
  });

  it("does not trim at all when there is no page limit", async () => {
    const { report } = await render(heavy, { maxPages: 0 });
    assert.deepEqual(report.dropped, []);
    assert.ok(report.pages >= 2);
    assert.equal(report.fits, true);
  });

  it("fits on A4 as well", async () => {
    const { report } = await render(heavy, { paper: "a4" });
    assert.equal(report.paper, "a4");
    assert.equal(report.pages, 1);
  });

  it("produces a PDF with a real text layer", async () => {
    const { pdf } = await render(light, {});
    const { extractText, getDocumentProxy } = await import("unpdf");
    const { text } = await extractText(await getDocumentProxy(new Uint8Array(pdf)), { mergePages: true });
    const t = String(text);
    assert.match(t, /Ada Lovelace/);
    assert.match(t, /EXPERIENCE/);
    assert.match(t, /ada@example\.com/);
  });
});

describe("renderCvPdf without a browser", () => {
  it("fails with a clear, typed error", async () => {
    await assert.rejects(
      renderCvPdf(composeDoc({ profile, master: light, recipe: normalizeRecipe({}) }), { maxPages: 1 }, { bin: null }),
      (err) => err.code === "NO_BROWSER" && /Chrome/.test(err.message),
    );
  });
});
