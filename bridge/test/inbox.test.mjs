import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseInbox, splitLines } from "../inbox.mjs";

describe("splitLines", () => {
  it("splits on LF and CRLF", () => {
    assert.deepEqual(splitLines("a\nb\r\nc"), ["a", "b", "c"]);
  });
});

describe("parseInbox", () => {
  it("parses unchecked and checked rows with company/role/location", () => {
    const md = [
      "- [ ] https://jobs.example.com/1 | Acme | Engineer | Remote | $100k",
      "- [x] https://jobs.example.com/2 | Beta | Manager",
    ].join("\n");
    const jobs = parseInbox(md);
    assert.equal(jobs.length, 2);
    assert.deepEqual(jobs[0], {
      line: 1,
      done: false,
      url: "https://jobs.example.com/1",
      company: "Acme",
      role: "Engineer",
      location: "Remote",
      compensation: "$100k",
      postedAt: undefined,
      note: undefined,
      labels: {},
    });
    assert.equal(jobs[1].done, true);
    assert.equal(jobs[1].company, "Beta");
    assert.equal(jobs[1].role, "Manager");
    assert.equal(jobs[1].location, undefined);
  });

  it("parses labeled posted and note segments", () => {
    const md =
      "- [ ] https://jobs.example.com/3 | Co | Role | SF | posted: 2026-01-15 | note: follow up";
    const [job] = parseInbox(md);
    assert.equal(job.postedAt, "2026-01-15");
    assert.equal(job.note, "follow up");
    assert.equal(job.labels.posted, "2026-01-15");
    assert.equal(job.labels.note, "follow up");
  });

  it("ignores invalid posted dates", () => {
    const md =
      "- [ ] https://jobs.example.com/4 | Co | Role | SF | posted: yesterday";
    const [job] = parseInbox(md);
    assert.equal(job.postedAt, undefined);
    assert.equal(job.labels.posted, "yesterday");
  });

  it("skips non-checkbox and non-URL lines", () => {
    const md = [
      "# Inbox",
      "- not a checkbox",
      "- [ ] no url here | Acme | Role",
      "- [ ] local:seed | SeedCo | Intern",
      "",
    ].join("\n");
    const jobs = parseInbox(md);
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].url, "local:seed");
    assert.equal(jobs[0].company, "SeedCo");
    assert.equal(jobs[0].line, 4);
  });

  it("handles CRLF line endings", () => {
    const md =
      "- [ ] https://a.example/1 | A | R\r\n- [x] https://b.example/2 | B | S\r\n";
    const jobs = parseInbox(md);
    assert.equal(jobs.length, 2);
    assert.equal(jobs[0].line, 1);
    assert.equal(jobs[1].line, 2);
    assert.equal(jobs[1].done, true);
  });
});
