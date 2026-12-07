import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeEntry } from "../portals.mjs";

describe("normalizeEntry", () => {
  it("requires a name", () => {
    assert.throws(
      () => normalizeEntry({ careers_url: "https://x.com" }, "tracked_companies"),
      /name is required/,
    );
  });

  it("requires careers_url for tracked companies", () => {
    assert.throws(
      () => normalizeEntry({ name: "Acme" }, "tracked_companies"),
      /careers_url is required/,
    );
  });

  it("requires careers_url or provider for job boards", () => {
    assert.throws(
      () => normalizeEntry({ name: "Board" }, "job_boards"),
      /job boards need careers_url or provider/,
    );
    const withProvider = normalizeEntry(
      { name: "Board", provider: "greenhouse" },
      "job_boards",
    );
    assert.equal(withProvider.provider, "greenhouse");
    assert.equal(withProvider.careers_url, undefined);
  });

  it("validates http(s) careers_url and accepts url alias", () => {
    assert.throws(
      () =>
        normalizeEntry(
          { name: "Acme", careers_url: "ftp://bad" },
          "tracked_companies",
        ),
      /careers_url must be/,
    );
    const entry = normalizeEntry(
      { name: "  Acme  ", url: "https://careers.acme.com/" },
      "tracked_companies",
    );
    assert.equal(entry.name, "Acme");
    assert.equal(entry.careers_url, "https://careers.acme.com/");
    assert.equal(entry.enabled, true);
  });

  it("merges from existing entry and respects enabled false", () => {
    const merged = normalizeEntry(
      { name: "Acme", enabled: false, notes: "keep" },
      "tracked_companies",
      {
        mergeFrom: {
          name: "Acme",
          careers_url: "https://careers.acme.com",
          provider: "ashby",
          max_pages: 3,
        },
      },
    );
    assert.equal(merged.enabled, false);
    assert.equal(merged.careers_url, "https://careers.acme.com");
    assert.equal(merged.provider, "ashby");
    assert.equal(merged.notes, "keep");
    assert.equal(merged.max_pages, 3);
  });

  it("coerces max_pages and clears empty passthrough fields", () => {
    const entry = normalizeEntry(
      {
        name: "Acme",
        careers_url: "https://careers.acme.com",
        max_pages: "5",
        notes: "",
        provider: "  lever  ",
      },
      "tracked_companies",
      { mergeFrom: { name: "Acme", careers_url: "https://careers.acme.com", notes: "old" } },
    );
    assert.equal(entry.max_pages, 5);
    assert.equal(entry.provider, "lever");
    assert.equal("notes" in entry, false);
  });

  it("rejects invalid api urls", () => {
    assert.throws(
      () =>
        normalizeEntry(
          {
            name: "Board",
            provider: "custom",
            api: "not-a-url",
          },
          "job_boards",
        ),
      /api must be/,
    );
  });
});
