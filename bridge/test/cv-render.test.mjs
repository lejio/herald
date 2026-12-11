import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { personalChecklist, personalFields } from "../../shared/cv-personal.mjs";
import { normalizeMaster } from "../cv-master.mjs";
import { defaultPaper, normalizeRecipe } from "../cv-recipe.mjs";
import { LEVELS, composeDoc, docUnits, escapeHtml, formatDate, inline, renderCvHtml } from "../cv-render.mjs";

const profile = {
  firstName: "Ada",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: "+1 555 0100",
  location: "London",
  linkedin: "https://www.linkedin.com/in/ada/",
  portfolio: "https://ada.dev",
  website: "https://ada.dev",
  headline: "Mathematician",
  links: [{ label: "Blog", url: "https://ada.dev/blog" }],
};

const master = normalizeMaster({
  summary: "Wrote the first program.",
  experience: [
    { id: "x1", company: "Analytical Engine Co", role: "Programmer", location: "London", start: "1842-01", end: "", current: true, bullets: [{ id: "b1", text: "Wrote notes on **Bernoulli numbers**" }, { id: "b2", text: "Second <script>alert(1)</script>" }] },
    { id: "x2", company: "Old Co", role: "Intern", start: "1840", end: "1841", bullets: [{ id: "b3", text: "Did stuff" }] },
  ],
  projects: [{ id: "p1", name: "Notes", url: "https://x.dev", tech: "Math", bullets: [{ id: "b4", text: "Published" }] }],
  education: [{ id: "d1", school: "Home", degree: "Self-taught", field: "Math", graduation: "1835-06" }],
  skills: [{ id: "s1", category: "Math", items: ["Calculus", "Algebra"] }],
  certifications: [{ id: "c1", title: "Cert", org: "Org", year: "1840" }],
  awards: [{ id: "a1", title: "Prize" }],
});

const doc = (recipe = {}) => composeDoc({ profile, master, recipe: normalizeRecipe(recipe, profile) });

describe("helpers", () => {
  it("escapes first, then applies bold", () => {
    assert.equal(escapeHtml(`<a href="x">&'`), "&lt;a href=&quot;x&quot;&gt;&amp;&#39;");
    assert.equal(inline("Cut **p99 <b>** latency"), "Cut <strong>p99 &lt;b&gt;</strong> latency");
    assert.equal(inline("a * b ** c"), "a * b ** c");
  });

  it("formats months, leaves free text alone", () => {
    assert.equal(formatDate("2022-06"), "Jun 2022");
    assert.equal(formatDate("2022-13"), "2022-13");
    assert.equal(formatDate("Summer 2021"), "Summer 2021");
    assert.equal(formatDate(""), "");
  });

  it("picks US Letter unless the profile is elsewhere", () => {
    assert.equal(defaultPaper({}), "letter");
    assert.equal(defaultPaper({ address: { country: "United States" } }), "letter");
    assert.equal(defaultPaper({ address: { country: "Germany" } }), "a4");
  });
});

describe("recipe", () => {
  it("falls back to safe defaults and keeps one page as the default", () => {
    const r = normalizeRecipe({ paper: "tabloid", font: "comic", maxPages: 9, hidden: ["a", 4, "a"] }, profile);
    assert.deepEqual(r, { paper: "letter", font: "sans", accent: "ink", maxPages: 1, educationFirst: false, headline: null, summaryMode: "master", summaryText: "", hidden: ["a"] });
    assert.equal(normalizeRecipe({ maxPages: 0 }).maxPages, 0);
  });
});

describe("composeDoc", () => {
  it("builds the header from the profile and de-duplicates links", () => {
    const d = doc();
    assert.equal(d.header.name, "Ada Lovelace");
    assert.equal(d.header.headline, "Mathematician");
    const texts = d.header.contact.map((c) => c.text);
    assert.deepEqual(texts, ["ada@example.com", "+1 555 0100", "London", "linkedin.com/in/ada", "ada.dev", "Blog"]);
  });

  it("lists personal details and leaves out the ones the recipe hides", () => {
    assert.deepEqual(
      personalFields(profile).map((f) => f.id),
      ["contact:name", "contact:email", "contact:phone", "contact:location", "contact:linkedin", "contact:portfolio", "contact:website", "contact:link:https://ada.dev/blog"],
    );
    assert.equal(personalFields({ address: { city: "London", region: "UK" } }).find((f) => f.id === "contact:location").text, "London, UK");
    assert.equal(personalChecklist(profile, "Analyst").find((row) => row.id === "contact:headline").text, "Analyst");

    const d = doc({ hidden: ["contact:email", "contact:phone", "contact:name", "contact:headline", "contact:portfolio"] });
    assert.equal(d.header.showName, false);
    assert.equal(d.header.name, "");
    assert.equal(d.header.headline, "");
    assert.deepEqual(d.header.contact.map((c) => c.text), ["London", "linkedin.com/in/ada", "ada.dev", "Blog"]);
    const html = renderCvHtml(d);
    assert.doesNotMatch(html, /<h1>/);
    assert.doesNotMatch(html, /ada@example/);
    assert.doesNotMatch(html, /Mathematician/);
    assert.match(html, /London/);
    assert.match(html, /ada\.dev/);
  });

  it("honours hidden ids, the summary mode and the headline override", () => {
    const d = doc({ hidden: ["x2", "b2", "s1"], summaryMode: "none", headline: "Analyst" });
    assert.equal(d.summary, null);
    assert.equal(d.header.headline, "Analyst");
    const exp = d.sections.find((s) => s.key === "experience");
    assert.deepEqual(exp.items.map((i) => i.id), ["x1"]);
    assert.deepEqual(exp.items[0].bullets.map((b) => b.id), ["b1"]);
    assert.equal(d.sections.find((s) => s.key === "skills"), undefined);
    assert.equal(doc({ summaryMode: "custom", summaryText: "Mine" }).summary.text, "Mine");
  });

  it("can lead with education", () => {
    assert.equal(doc({ educationFirst: true }).sections[0].key, "education");
    assert.equal(doc().sections[0].key, "experience");
  });

  it("lists every hideable unit once", () => {
    const ids = docUnits(doc()).map((u) => u.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(["summary", "x1", "b1", "p1", "d1", "s1", "c1", "a1"].every((id) => ids.includes(id)));
  });
});

describe("renderCvHtml", () => {
  it("renders content, escapes it, and marks units", () => {
    const html = renderCvHtml(doc());
    assert.match(html, /<h1>Ada Lovelace<\/h1>/);
    assert.match(html, /Jan 1842 \u2013 Present/);
    assert.match(html, /<strong>Bernoulli numbers<\/strong>/);
    assert.doesNotMatch(html, /<script>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(html, /data-unit="b1"/);
    assert.match(html, /<a href="mailto:ada@example\.com">/);
    assert.match(html, /1840 \u2013 1841/);
  });

  it("drops hidden units and any section left empty", () => {
    const html = renderCvHtml(doc(), { hidden: ["p1", "b2", "c1", "a1"] });
    assert.doesNotMatch(html, /data-sec="projects"/);
    assert.doesNotMatch(html, /data-sec="certifications"/);
    assert.doesNotMatch(html, /data-unit="b2"/);
    assert.match(html, /data-unit="b1"/);
    assert.doesNotMatch(renderCvHtml(doc(), { hidden: ["summary"] }), /data-sec="summary"/);
  });

  it("sets page size, margins and type from the density level, within a readable floor", () => {
    const l0 = renderCvHtml(doc(), { level: 0 });
    const last = renderCvHtml(doc(), { level: LEVELS.length - 1 });
    assert.match(l0, /size: Letter; margin: 0\.7in/);
    assert.match(last, /margin: 0\.45in/);
    assert.match(renderCvHtml(doc({ paper: "a4" })), /size: A4/);
    assert.ok(LEVELS.every((l) => l.font >= 9.5));
    assert.ok(LEVELS.every((l, i) => i === 0 || (l.font <= LEVELS[i - 1].font && l.margin <= LEVELS[i - 1].margin)));
  });

  it("keeps the text layer plain for ATS parsers", () => {
    const html = renderCvHtml(doc());
    assert.doesNotMatch(html, /letter-spacing|small-caps|::before|position:\s*absolute|<table/);
  });

  it("copes with a name-less profile", () => {
    const d = composeDoc({ profile: {}, master, recipe: normalizeRecipe({}) });
    assert.match(renderCvHtml(d), /<h1>Your name<\/h1>/);
  });
});
