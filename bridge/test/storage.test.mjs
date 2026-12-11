import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";

describe("storage usage and reset", () => {
  let env;
  let storage;
  let profile;
  let db;

  before(async () => {
    env = await withTempDataRoot();
    storage = await import("../storage.mjs");
    profile = await import("../profile.mjs");
    db = await import("../db.mjs");
  });
  after(async () => {
    await env.cleanup();
  });
  beforeEach(async () => {
    await env.cleanup();
    env = await withTempDataRoot();
    const { ensureDataLayout } = await import("../paths.mjs");
    await ensureDataLayout();
  });

  it("reports usage with every group and counts", async () => {
    const usage = await storage.getStorageUsage();
    assert.equal(usage.dataRoot, env.dataRoot);
    assert.ok(usage.totalBytes > 0);
    const ids = usage.items.map((i) => i.id);
    for (const id of ["database", "cvs", "jobDetails", "scanHistory", "activity", "applyBrowser", "files"]) {
      assert.ok(ids.includes(id), id);
    }
    assert.equal(usage.counts.jobs, 0);
  });

  it("clears the apply browser data and activity log", async () => {
    await mkdir(join(env.dataRoot, "apply-browser-profile"), { recursive: true });
    await writeFile(join(env.dataRoot, "apply-browser-profile", "Cookies"), "x".repeat(2000));
    let usage = await storage.getStorageUsage();
    assert.ok(usage.items.find((i) => i.id === "applyBrowser").bytes >= 2000);
    usage = await storage.clearStorage("applyBrowser");
    assert.equal(usage.items.find((i) => i.id === "applyBrowser").bytes, 0);
    await assert.rejects(storage.clearStorage("database"), /Can't clear/);
    await storage.clearStorage("activity");
  });

  it("resets the profile but not jobs, and everything wipes owned files", async () => {
    profile.setProfile({ firstName: "Ada" });
    profile.completeOnboarding();
    await storage.resetData("profile");
    assert.equal(profile.getProfileState().profile.firstName, "");
    assert.equal(profile.getProfileState().onboardingCompleted, false);

    await mkdir(join(env.dataRoot, "apply-browser-profile"), { recursive: true });
    profile.setProfile({ firstName: "Grace" });
    await storage.resetData("everything");
    assert.equal(existsSync(join(env.dataRoot, "apply-browser-profile")), false);
    assert.equal(profile.getProfileState().profile.firstName, "");
    assert.ok(db.getDb());
    await assert.rejects(storage.resetData("nope"), /Unknown reset scope/);
  });

  it("writes an export file", async () => {
    const out = await storage.writeExportFile({ a: 1 });
    assert.ok(existsSync(out.path));
    assert.ok(out.bytes > 0);
  });
});
