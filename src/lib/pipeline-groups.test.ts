import { describe, expect, it } from "vitest";
import type { CompanySummary, InboxJob } from "../api";
import {
  applicationMonths,
  findCompanyForJob,
  groupJobsByCompany,
} from "./pipeline-groups";

function company(
  partial: Partial<CompanySummary> & { name: string; slug: string },
): CompanySummary {
  return {
    id: 1,
    website: "",
    careersUrl: "",
    notes: "",
    aliases: [],
    tracked: true,
    useDefaults: true,
    lifetimeLimit: 3,
    periodLimit: null,
    periodDays: 30,
    customLimits: { lifetimeLimit: 3, periodLimit: null, periodDays: 30 },
    blacklisted: false,
    counts: {
      inbox: 0,
      applied: 0,
      interview: 0,
      rejected: 0,
      accepted: 0,
      skip: 0,
      lifetimeApplied: 0,
      periodApplied: 0,
    },
    atLimit: false,
    bestScore: null,
    lastApplied: null,
    appliedAts: [],
    undatedApplied: 0,
    ...partial,
  };
}

function job(
  partial: Partial<InboxJob> & { id: number; company: string },
): InboxJob {
  return {
    line: partial.id,
    done: false,
    url: `https://jobs.example.com/${partial.id}`,
    role: String(partial.id),
    ...partial,
  };
}

describe("applicationMonths", () => {
  it("spans exactly twelve calendar months across year boundaries", () => {
    const months = applicationMonths(
      [
        "2025-12-01",
        "2026-01-31",
        "2026-11-01",
        "2026-11-11",
        "2025-11-30",
        "2026-11-12",
      ],
      "2026-11-11",
    );
    expect(months).toHaveLength(12);
    expect(months[0].key).toBe("2025-12");
    expect(months[months.length - 1]!.key).toBe("2026-11");
    expect(months[0].count).toBe(1);
    expect(months[1].count).toBe(1);
    expect(months[months.length - 1]!.count).toBe(2);
  });

  it("skips empty and future dates", () => {
    const months = applicationMonths(
      [null, undefined, "", "2026-11-12"],
      "2026-11-11",
    );
    expect(months.every((m) => m.count === 0)).toBe(true);
  });
});

describe("groupJobsByCompany", () => {
  const companies = [
    company({
      id: 1,
      name: "Acme",
      slug: "acme",
      counts: {
        inbox: 2,
        applied: 1,
        interview: 0,
        rejected: 0,
        accepted: 0,
        skip: 0,
        lifetimeApplied: 3,
        periodApplied: 1,
      },
    }),
    company({
      id: 2,
      name: "Bravo",
      slug: "bravo",
      counts: {
        inbox: 0,
        applied: 0,
        interview: 0,
        rejected: 0,
        accepted: 0,
        skip: 0,
        lifetimeApplied: 1,
        periodApplied: 0,
      },
    }),
  ];

  const jobs = [
    job({ id: 1, company: "Acme", role: "a", score: 4.5 }),
    job({ id: 2, company: "Acme", role: "b", score: 2.2 }),
    job({ id: 3, company: "Acme", role: "c" }),
    job({ id: 4, company: "Bravo", role: "d", score: 4.1 }),
    job({ id: 5, company: "Bravo", role: "e", score: 3.8 }),
    job({ id: 6, company: "Unknown", role: "u" }),
  ];

  it("descending score ranks companies by max and keeps jobs together", () => {
    const groups = groupJobsByCompany(jobs, companies, {
      key: "score",
      dir: "desc",
    });
    expect(groups.map((g) => g.name)).toEqual(["Acme", "Bravo", "Unknown"]);
    expect(groups[0].jobs.map((j) => j.id)).toEqual([1, 2, 3]);
  });

  it("ascending score ranks by minimum; unknowns last", () => {
    const groups = groupJobsByCompany(jobs, companies, {
      key: "score",
      dir: "asc",
    });
    expect(groups.map((g) => g.name)).toEqual(["Acme", "Bravo", "Unknown"]);
    expect(groups[0].jobs.map((j) => j.id)).toEqual([2, 1, 3]);

    const customJobs = [
      job({ id: 10, company: "High", role: "h1", score: 4.9 }),
      job({ id: 11, company: "High", role: "h2", score: 4.3 }),
      job({ id: 12, company: "Low", role: "l1", score: 4.8 }),
      job({ id: 13, company: "Low", role: "l2", score: 1.2 }),
    ];
    const customCompanies = [
      company({ id: 10, name: "High", slug: "high" }),
      company({ id: 11, name: "Low", slug: "low" }),
    ];
    expect(
      groupJobsByCompany(customJobs, customCompanies, {
        key: "score",
        dir: "desc",
      })[0].name,
    ).toBe("High");
    expect(
      groupJobsByCompany(customJobs, customCompanies, {
        key: "score",
        dir: "asc",
      })[0].name,
    ).toBe("Low");
  });

  it("sorts groups by applied / inbox without changing company counts", () => {
    const byApplied = groupJobsByCompany(jobs, companies, {
      key: "applied",
      dir: "desc",
    });
    expect(byApplied[0].name).toBe("Acme");
    expect(byApplied[0].company?.counts.lifetimeApplied).toBe(3);

    const byInbox = groupJobsByCompany(jobs, companies, {
      key: "inbox",
      dir: "desc",
    });
    expect(byInbox[0].name).toBe("Acme");
    expect(byInbox[0].company?.counts.inbox).toBe(2);
  });

  it("filters to a company slug for inbox drill-down", () => {
    const groups = groupJobsByCompany(
      jobs,
      companies,
      { key: "score", dir: "desc" },
      "acme",
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].jobs.map((j) => j.id)).toEqual([1, 2, 3]);
  });

  it("matches aliases via findCompanyForJob", () => {
    const c = company({
      id: 9,
      name: "Meta",
      slug: "meta",
      aliases: ["Facebook"],
    });
    expect(findCompanyForJob("Facebook", [c])?.slug).toBe("meta");
    expect(findCompanyForJob("meta", [c])?.slug).toBe("meta");
    expect(findCompanyForJob("Other", [c])).toBeNull();
  });
});
