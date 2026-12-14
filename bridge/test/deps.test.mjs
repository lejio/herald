import test from "node:test";
import assert from "node:assert/strict";
import { checkNodeVersion, probeEnvironment } from "../deps.mjs";

test("checkNodeVersion accepts current Node", () => {
  const result = checkNodeVersion(process.versions.node);
  assert.equal(result.ok, true);
  assert.equal(result.id, "node");
});

test("checkNodeVersion rejects old Node", () => {
  const result = checkNodeVersion("18.20.0");
  assert.equal(result.ok, false);
});

test("probeEnvironment returns checks", async () => {
  const report = await probeEnvironment();
  assert.equal(report.product, "Herald");
  assert.ok(Array.isArray(report.checks));
  assert.ok(report.checks.some((c) => c.id === "node"));
  assert.ok(report.checks.some((c) => c.id === "browser"));
  assert.ok(report.checks.some((c) => c.id === "careerOps"));
  assert.ok(report.checks.some((c) => c.id === "obscura"));
});
