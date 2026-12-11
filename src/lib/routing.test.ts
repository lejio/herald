import { describe, expect, it } from "vitest";
import { parseHash, routeToHash } from "./routing";

describe("routing", () => {
  it("parses and serializes the activity route", () => {
    expect(parseHash("#/activity")).toEqual({ section: "activity" });
    expect(routeToHash({ section: "activity" })).toBe("#/activity");
  });

  it("still defaults unknown hashes to scan history", () => {
    expect(parseHash("#/nope")).toEqual({ section: "scan", sub: "history" });
  });

  it("round-trips jobs status routes", () => {
    const route = parseHash("#/jobs/skip");
    expect(route).toEqual({ section: "jobs", status: "skip" });
    expect(routeToHash(route)).toBe("#/jobs/skip");
  });
});
