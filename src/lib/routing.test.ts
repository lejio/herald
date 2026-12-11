import { describe, expect, it } from "vitest";
import { parseHash, routeToHash } from "./routing";

describe("routing", () => {
  it("defaults unknown hashes to the pipeline inbox", () => {
    expect(parseHash("#/nope")).toEqual({ section: "pipeline", status: "inbox" });
    expect(parseHash("")).toEqual({ section: "pipeline", status: "inbox" });
  });

  it("round-trips pipeline status routes", () => {
    const route = parseHash("#/pipeline/skip");
    expect(route).toEqual({ section: "pipeline", status: "skip" });
    expect(routeToHash(route)).toBe("#/pipeline/skip");
  });

  it("redirects legacy hashes", () => {
    expect(parseHash("#/jobs/applied")).toEqual({ section: "pipeline", status: "applied" });
    expect(parseHash("#/scan")).toEqual({ section: "discover", sub: "scans" });
    expect(parseHash("#/scan/schedule")).toEqual({ section: "discover", sub: "schedules" });
    expect(parseHash("#/scan/run/42")).toEqual({ section: "discover", sub: "run", runId: "42" });
    expect(parseHash("#/activity")).toEqual({ section: "discover", sub: "activity" });
    expect(parseHash("#/portals")).toEqual({ section: "sources", kind: "pages" });
    expect(parseHash("#/filters")).toEqual({ section: "preferences" });
    expect(parseHash("#/companies/acme")).toEqual({
      section: "sources",
      kind: "companies",
      slug: "acme",
    });
  });

  it("round-trips discover, sources, profile and settings", () => {
    for (const hash of [
      "#/discover",
      "#/discover/schedules",
      "#/discover/activity",
      "#/discover/run/7",
      "#/sources/boards",
      "#/sources/companies/acme",
      "#/profile",
      "#/profile/cvs",
      "#/settings",
      "#/settings/storage",
      "#/preferences",
    ]) {
      expect(routeToHash(parseHash(hash))).toBe(hash);
    }
  });

  it("parses the apply route", () => {
    const route = parseHash("#/apply/123");
    expect(route).toEqual({ section: "apply", jobId: "123" });
    expect(routeToHash(route)).toBe("#/apply/123");
    expect(parseHash("#/apply")).toEqual({ section: "pipeline", status: "inbox" });
  });
});
