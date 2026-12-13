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
    expect(parseHash("#/pipeline/evaluate")).toEqual({
      section: "pipeline",
      status: "evaluate",
    });
    expect(routeToHash({ section: "pipeline", status: "evaluate" })).toBe(
      "#/pipeline/evaluate",
    );
    expect(parseHash("#/pipeline/ready")).toEqual({
      section: "pipeline",
      status: "ready",
    });
    expect(routeToHash({ section: "pipeline", status: "ready" })).toBe(
      "#/pipeline/ready",
    );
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
      "#/profile/memory",
      "#/cvs",
      "#/cvs/master",
      "#/cvs/studio",
      "#/settings",
      "#/settings/storage",
      "#/preferences",
    ]) {
      expect(routeToHash(parseHash(hash))).toBe(hash);
    }
  });

  it("keeps old CV links working", () => {
    expect(parseHash("#/profile/cvs")).toEqual({ section: "cvs" });
    expect(parseHash("#/cv/studio")).toEqual({ section: "cvs", part: "studio" });
    expect(routeToHash(parseHash("#/cvs/favourites"))).toBe("#/cvs");
    expect(parseHash("#/cvs/nope")).toEqual({ section: "cvs", part: undefined });
  });

  it("parses the apply route", () => {
    const route = parseHash("#/apply/123");
    expect(route).toEqual({ section: "apply", jobId: "123" });
    expect(routeToHash(route)).toBe("#/apply/123");
    expect(parseHash("#/apply")).toEqual({ section: "pipeline", status: "inbox" });
  });

  it("round-trips the home cover route", () => {
    const route = parseHash("#/home");
    expect(route).toEqual({ section: "home" });
    expect(routeToHash(route)).toBe("#/home");
  });
});
