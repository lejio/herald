import { describe, expect, it } from "vitest";
import {
  buildScanRequest,
  defaultScanParams,
  scanOptionsFromState,
  scanParamsFromOptions,
  summarizeScanOptions,
} from "./scan-params";

describe("freehire scan params", () => {
  it("round-trips extra query controls through schedule options", () => {
    const state = {
      ...defaultScanParams("freehire"),
      scanDepth: 100,
      freehireQ: "software engineer",
      freehireQFields: "title",
      freehireCategory: "software_engineering,backend,frontend,fullstack",
      freehireSkills: "typescript",
      freehireCountries: "US",
      freehireRegions: "north_america",
      freehireCities: "Austin",
      freehireWorkMode: "remote",
      freehireSeniority: "senior",
      freehireEmploymentType: "full_time",
      freehireSort: "posted_at",
      freehireOrder: "asc",
      freehireOffset: 100,
      freehireHideSeen: true,
      freehireSalaryMin: "85000",
      freehireSalaryMax: "300000",
      freehireSalaryCurrency: "USD",
    };

    const request = buildScanRequest(state);
    expect(request).toMatchObject({
      scanType: "freehire",
      limit: 100,
      q: "software engineer",
      q_fields: "title",
      category: "software_engineering,backend,frontend,fullstack",
      skills: "typescript",
      countries: "US",
      regions: "north_america",
      cities: "Austin",
      work_mode: "remote",
      seniority: "senior",
      employment_type: "full_time",
      sort: "posted_at",
      order: "asc",
      offset: 100,
      hide_seen: true,
      salary_min: 85000,
      salary_max: 300000,
      salary_currency: "USD",
    });

    const restored = scanParamsFromOptions("freehire", scanOptionsFromState(state));
    expect(restored.freehireCategory).toBe(state.freehireCategory);
    expect(restored.freehireHideSeen).toBe(true);
    expect(restored.freehireOffset).toBe(100);
    expect(restored.freehireSort).toBe("posted_at");
    expect(summarizeScanOptions("freehire", scanOptionsFromState(state))).toContain(
      "hide seen",
    );
  });
});
