import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fenceCodexArgs, fencingReport } from "../cli-fencing.mjs";
import { capabilitiesFor } from "../worker-capabilities.mjs";

describe("cli-fencing", () => {
  it("fences codex evaluate with approval never and sandbox", () => {
    const caps = capabilitiesFor("evaluate");
    const args = fenceCodexArgs(["exec", "prompt here"], caps);
    assert.ok(args.includes("--ask-for-approval"));
    assert.ok(args.includes("never"));
    assert.ok(args.includes("--search"));
    assert.ok(args.some((a) => String(a).includes("sandbox_mode=")));
    assert.equal(args[args.length - 1], "prompt here");
  });

  it("keeps pdf workers read-only without search", () => {
    const caps = capabilitiesFor("pdf");
    const args = fenceCodexArgs(["exec", "make pdf"], caps);
    assert.ok(args.includes("-c"));
    assert.ok(args.includes("sandbox_mode=read-only"));
    assert.ok(!args.includes("--search"));
  });

  it("keeps apply-draft workers read-only without search", () => {
    const caps = capabilitiesFor("apply-draft");
    const args = fenceCodexArgs(["exec", "draft answers"], caps);
    assert.ok(args.includes("sandbox_mode=read-only"));
    assert.ok(!args.includes("--search"));
  });

  it("reports partial fence for fetch-without-write", () => {
    const report = fencingReport({
      cliId: "codex",
      cliName: "Codex",
      capabilities: capabilitiesFor("evaluate"),
    });
    assert.equal(report.level, "partial");
  });
});
