import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { verifyCvFacts, extractMetricClaims } from "../cv-facts.mjs";

describe("cv-facts", () => {
  it("extracts metric claims", () => {
    const claims = extractMetricClaims("Grew revenue 40% and saved $1,200k");
    assert.ok(claims.some((c) => c.includes("40%")));
  });

  it("passes when metrics exist in master", () => {
    const master = {
      experience: [{ bullets: [{ text: "Grew revenue 40% YoY" }] }],
    };
    const ok = verifyCvFacts({ summary: "Grew revenue 40% for the team." }, master);
    assert.equal(ok.ok, true);
  });

  it("fails when metrics are invented", () => {
    const master = { summary: "Built APIs in TypeScript" };
    const bad = verifyCvFacts({ summary: "Grew ARR 250% in one quarter" }, master);
    assert.equal(bad.ok, false);
    assert.ok(bad.violations.length > 0);
  });
});
