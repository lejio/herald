import { describe, expect, it } from "vitest";
import type { CompanyJob } from "@/api";
import {
  buildCalendar,
  formatCompensation,
  formatTracking,
  jobFilterCounts,
  jobMatchesFilter,
  normalizeUrl,
  parseTrackingFields,
  relativeDay,
  scoreTone,
  searchJobs,
  sortJobs,
  toFieldValues,
  trackingUsage,
} from "./company";

const job = (over: Partial<CompanyJob>): CompanyJob => ({
  line: 1,
  done: false,
  url: "https://example.com",
  company: "Acme",
  role: "Engineer",
  status: "inbox",
  ...over,
});

describe("scoreTone", () => {
  it("buckets scores", () => {
    expect(scoreTone(4.6)).toBe("high");
    expect(scoreTone(4)).toBe("high");
    expect(scoreTone(3.4)).toBe("mid");
    expect(scoreTone(2.9)).toBe("low");
    expect(scoreTone(undefined)).toBe("none");
    expect(scoreTone(null)).toBe("none");
  });
});

describe("relativeDay", () => {
  const now = new Date(2026, 11, 11, 10, 0, 0);
  it("describes recent and old dates", () => {
    expect(relativeDay(new Date(2026, 11, 11, 1).toISOString(), now)).toBe("Today");
    expect(relativeDay(new Date(2026, 11, 10).toISOString(), now)).toBe("Yesterday");
    expect(relativeDay(new Date(2026, 11, 6).toISOString(), now)).toBe("5d ago");
    expect(relativeDay(new Date(2026, 10, 20).toISOString(), now)).toBe("3w ago");
    expect(relativeDay(new Date(2026, 8, 1).toISOString(), now)).toBe("3mo ago");
    expect(relativeDay("", now)).toBe("");
    expect(relativeDay("nope", now)).toBe("");
  });
});

describe("jobs", () => {
  const jobs = [
    job({ id: 1, role: "Backend", status: "inbox", score: 3.2 }),
    job({ id: 2, role: "Frontend", status: "inbox", score: 4.5 }),
    job({ id: 3, role: "Data", status: "applied" }),
    job({ id: 4, role: "SRE", status: "rejected" }),
    job({ id: 5, role: "PM", status: "skip", location: "Remote" }),
    job({ id: 6, role: "Unrated", status: "inbox" }),
  ];

  it("filters and counts", () => {
    expect(jobMatchesFilter(jobs[0], "open")).toBe(true);
    expect(jobMatchesFilter(job({ status: "ready" }), "open")).toBe(true);
    expect(jobMatchesFilter(jobs[3], "applied")).toBe(true);
    expect(jobMatchesFilter(jobs[4], "skipped")).toBe(true);
    expect(jobFilterCounts(jobs)).toEqual({
      open: 3,
      applied: 2,
      skipped: 1,
      all: 6,
    });
  });

  it("sorts live pipeline first, then best fit, then newest", () => {
    expect(sortJobs(jobs).map((j) => j.role)).toEqual([
      "Data",
      "Frontend",
      "Backend",
      "Unrated",
      "SRE",
      "PM",
    ]);
  });

  it("searches role, location and compensation", () => {
    expect(searchJobs(jobs, "remote").map((j) => j.id)).toEqual([5]);
    expect(searchJobs(jobs, "  ").length).toBe(6);
    expect(searchJobs(jobs, "zzz")).toEqual([]);
  });
});

describe("tracking", () => {
  it("formats limits", () => {
    expect(
      formatTracking({ lifetimeLimit: 3, periodLimit: null, periodDays: 30 }),
    ).toBe("3 lifetime · no period cap");
    expect(
      formatTracking({ lifetimeLimit: 3, periodLimit: 2, periodDays: 14 }),
    ).toBe("3 lifetime · 2 per 14 days");
  });

  it("computes usage and clamps the ratio", () => {
    const usage = trackingUsage({
      counts: { lifetimeApplied: 5, periodApplied: 1 } as never,
      lifetimeLimit: 3,
      periodLimit: 2,
      periodDays: 30,
    });
    expect(usage.lifetime.ratio).toBe(1);
    expect(usage.period).toMatchObject({ used: 1, limit: 2, days: 30, ratio: 0.5 });
    expect(
      trackingUsage({
        counts: { lifetimeApplied: 0, periodApplied: 0 } as never,
        lifetimeLimit: 3,
        periodLimit: null,
        periodDays: 30,
      }).period,
    ).toBeNull();
  });

  it("round-trips and validates field values", () => {
    const t = { lifetimeLimit: 4, periodLimit: null, periodDays: 45 };
    expect(parseTrackingFields(toFieldValues(t))).toEqual({ ok: true, value: t });
    expect(
      parseTrackingFields({ lifetimeLimit: "2", periodLimit: "1", periodDays: "7" }),
    ).toEqual({
      ok: true,
      value: { lifetimeLimit: 2, periodLimit: 1, periodDays: 7 },
    });

    const bad = (v: Partial<ReturnType<typeof toFieldValues>>) =>
      parseTrackingFields({ lifetimeLimit: "3", periodLimit: "", periodDays: "30", ...v });
    expect(bad({ lifetimeLimit: "" })).toMatchObject({ ok: false });
    expect(bad({ lifetimeLimit: "0" })).toMatchObject({ ok: false });
    expect(bad({ lifetimeLimit: "101" })).toMatchObject({ ok: false });
    expect(bad({ periodLimit: "1.5" })).toMatchObject({ ok: false });
    expect(bad({ periodDays: "400" })).toMatchObject({ ok: false });
  });
});

describe("buildCalendar", () => {
  // Friday 2026-12-11
  const now = new Date(2026, 11, 11, 15, 0, 0);

  it("builds 12 full weeks ending this week with future days empty", () => {
    const { cells } = buildCalendar([], now, 12);
    expect(cells).toHaveLength(84);
    expect(cells[0].key).toBe("2026-09-21"); // Monday, 11 weeks before this Monday
    expect(cells[77].key).toBe("2026-12-07"); // this week's Monday
    expect(cells[81].key).toBe("2026-12-11"); // today
    expect(cells[81].future).toBe(false);
    expect(cells[82].future).toBe(true);
  });

  it("counts applications by local day and ignores junk", () => {
    const { cells, total, max } = buildCalendar(
      [
        new Date(2026, 11, 11, 9).toISOString(),
        new Date(2026, 11, 11, 20).toISOString(),
        new Date(2026, 10, 12, 12).toISOString(),
        new Date(2020, 0, 1).toISOString(), // outside window
        "garbage",
        undefined,
      ],
      now,
    );
    expect(total).toBe(3);
    expect(max).toBe(2);
    expect(cells.find((c) => c.key === "2026-12-11")?.count).toBe(2);
    expect(cells.find((c) => c.key === "2026-11-12")?.count).toBe(1);
  });
});

describe("normalizeUrl", () => {
  it("adds a scheme and rejects unsafe or invalid input", () => {
    expect(normalizeUrl("")).toBe("");
    expect(normalizeUrl("   ")).toBe("");
    expect(normalizeUrl("openai.com")).toBe("https://openai.com/");
    expect(normalizeUrl(" https://jobs.example.com/careers ")).toBe(
      "https://jobs.example.com/careers",
    );
    expect(normalizeUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeUrl("ftp://example.com")).toBeNull();
    expect(normalizeUrl("not a url")).toBeNull();
    expect(normalizeUrl("localhost")).toBeNull();
  });
});

describe("formatCompensation", () => {
  it("shortens plain ranges and leaves other text alone", () => {
    expect(formatCompensation("266000-400000 USD")).toBe("$266k–$400k");
    expect(formatCompensation("70000-90000 GBP")).toBe("£70k–£90k");
    expect(formatCompensation("90000-120000 CHF")).toBe("90k–120k CHF");
    expect(formatCompensation("120000 - 150000")).toBe("120k–150k");
    expect(formatCompensation("$150k – $200k + equity")).toBe("$150k – $200k + equity");
    expect(formatCompensation(undefined)).toBe("");
  });
});
