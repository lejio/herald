import test from "node:test";
import assert from "node:assert/strict";
import { monthToIso, parseCareerOpsCv, parseDateRange } from "../cv-markdown.mjs";

const SAMPLE = `# Ada Lovelace

ada@example.com
https://github.com/ada

## Professional Summary

Engineer who
likes engines.

## Technical Skills

- **Languages:** Python, C++, SQL.
- **Cloud (AWS):** Lambda, S3 (with CDK, Terraform), Docker.

## Work Experience

### Analytical Engines Ltd
**Senior Engineer** — London, UK  
Feb 2025 – Present

- Built the **first** program.
- Cut cost by 60% with [a tool](https://x.test).

### Babbage & Co
**Intern** — Remote  
May 2024 – Dec 2024

- Did things.

## Education

### University of London
**Bachelor of Science in Mathematics** — Graduated Dec 2024  
GPA: 3.9

- Relevant coursework: Logic.

## Publications

- A paper.
`;

test("monthToIso and parseDateRange", () => {
  assert.equal(monthToIso("Feb 2025"), "2025-02");
  assert.equal(monthToIso("September 2020"), "2020-09");
  assert.equal(monthToIso("2021"), "2021");
  assert.deepEqual(parseDateRange("Feb 2025 – Present"), { start: "2025-02", end: "", current: true });
  assert.deepEqual(parseDateRange("May 2024 – Dec 2024"), { start: "2024-05", end: "2024-12", current: false });
  assert.equal(parseDateRange("not a date"), null);
});

test("parses the career-ops cv.md layout", () => {
  const { master, skipped, contact, counts } = parseCareerOpsCv(SAMPLE);
  assert.equal(master.summary, "Engineer who likes engines.");
  assert.deepEqual(master.skills.map((s) => s.category), ["Languages", "Cloud (AWS)"]);
  assert.deepEqual(master.skills[0].items, ["Python", "C++", "SQL"]);
  assert.deepEqual(master.skills[1].items, ["Lambda", "S3 (with CDK, Terraform)", "Docker"]);

  assert.equal(master.experience.length, 2);
  const [a, b] = master.experience;
  assert.equal(a.company, "Analytical Engines Ltd");
  assert.equal(a.role, "Senior Engineer");
  assert.equal(a.location, "London, UK");
  assert.deepEqual([a.start, a.end, a.current], ["2025-02", "", true]);
  assert.equal(a.bullets[0].text, "Built the **first** program.");
  assert.equal(a.bullets[1].text, "Cut cost by 60% with a tool.");
  assert.deepEqual([b.start, b.end, b.current], ["2024-05", "2024-12", false]);

  const [e] = master.education;
  assert.deepEqual(
    [e.school, e.degree, e.field, e.graduation, e.gpa, e.details],
    ["University of London", "Bachelor of Science", "Mathematics", "2024-12", "3.9", "Relevant coursework: Logic."],
  );

  assert.deepEqual(skipped, []);
  assert.equal(master.awards.length, 1);
  assert.match(master.awards[0].title, /paper|A paper/i);
  assert.equal(contact.email, "ada@example.com");
  assert.deepEqual(counts, { experience: 2, projects: 0, education: 1, skills: 2, awards: 1, bullets: 3 });
});

test("an empty or unrelated file gives an empty master", () => {
  const { master, counts } = parseCareerOpsCv("hello");
  assert.equal(counts.experience, 0);
  assert.equal(master.summary, "");
});
