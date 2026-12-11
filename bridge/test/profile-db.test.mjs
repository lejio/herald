import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { withTempDataRoot } from "./helpers.mjs";

describe("profile + onboarding db APIs", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../profile.mjs")} */
  let profile;
  /** @type {typeof import("../portals.mjs")} */
  let portals;
  /** @type {typeof import("../db.mjs")} */
  let db;

  before(async () => {
    env = await withTempDataRoot();
    profile = await import("../profile.mjs");
    portals = await import("../portals.mjs");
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

  it("starts with empty profile and incomplete onboarding", () => {
    const state = profile.getProfileState();
    assert.equal(state.onboardingCompleted, false);
    assert.equal(state.profile.profileName, "");
    assert.equal(state.profile.firstName, "");
    assert.equal(state.profile.email, "");
  });

  it("saves optional fields including profile name and name parts", () => {
    const saved = profile.setProfile({
      profileName: "ada.lovelace",
      firstName: "Ada",
      middleName: "Augusta",
      lastName: "Lovelace",
      email: "ada@example.com",
      location: "London",
    });
    assert.equal(saved.profileName, "ada.lovelace");
    assert.equal(saved.firstName, "Ada");
    assert.equal(saved.middleName, "Augusta");
    assert.equal(saved.lastName, "Lovelace");
    assert.equal(saved.email, "ada@example.com");

    const merged = profile.setProfile({ github: "https://github.com/ada" });
    assert.equal(merged.profileName, "ada.lovelace");
    assert.equal(merged.github, "https://github.com/ada");
  });

  it("allows empty profile save (all optional)", () => {
    const saved = profile.setProfile({});
    assert.equal(saved.profileName, "");
    assert.equal(saved.firstName, "");
  });

  it("rejects profile name with spaces or invalid characters", () => {
    assert.throws(
      () => profile.setProfile({ profileName: "ada lovelace" }),
      /cannot contain spaces/,
    );
    assert.throws(
      () => profile.setProfile({ profileName: "ada@lovelace" }),
      /letters, numbers/,
    );
  });

  it("rejects invalid email and non-http urls when provided", () => {
    assert.throws(
      () => profile.setProfile({ email: "not-an-email" }),
      /Email looks invalid/,
    );
    assert.throws(
      () =>
        profile.setProfile({
          email: "a@b.co",
          website: "example.com",
        }),
      /Website must start/,
    );
  });

  it("migrates legacy nickname and name fields", () => {
    const fromNickname = profile.normalizeProfile({
      nickname: "ada",
      email: "ada@example.com",
    });
    assert.equal(fromNickname.profileName, "ada");

    const fromName = profile.normalizeProfile({
      name: "Ada Augusta Lovelace",
      email: "ada@example.com",
    });
    assert.equal(fromName.firstName, "Ada");
    assert.equal(fromName.middleName, "Augusta");
    assert.equal(fromName.lastName, "Lovelace");
  });

  it("completes and resets onboarding without clearing profile", () => {
    profile.setProfile({
      profileName: "ada",
      firstName: "Ada",
      email: "ada@example.com",
    });
    let state = profile.completeOnboarding();
    assert.equal(state.onboardingCompleted, true);
    assert.equal(state.profile.profileName, "ada");

    state = profile.resetOnboarding();
    assert.equal(state.onboardingCompleted, false);
    assert.equal(state.profile.profileName, "ada");
  });

  it("preserves user_profile across portal replace/import", async () => {
    profile.setProfile({
      profileName: "ada",
      firstName: "Ada",
      email: "ada@example.com",
      linkedin: "https://linkedin.com/in/ada",
    });

    await portals.upsertPortal({
      entry: { name: "Acme", careers_url: "https://careers.acme.com" },
    });

    const handle = db.getDb();
    db.replacePortalsDoc(handle, {
      tracked_companies: [
        { name: "Beta", careers_url: "https://careers.beta.com" },
      ],
      job_boards: [],
      title_filter: { positive: ["engineer"] },
    });

    const state = profile.getProfileState();
    assert.equal(state.profile.profileName, "ada");
    assert.equal(state.profile.firstName, "Ada");
    assert.equal(state.profile.linkedin, "https://linkedin.com/in/ada");

    const listed = await portals.listPortals();
    assert.equal(listed.tracked_companies.length, 1);
    assert.equal(listed.tracked_companies[0].name, "Beta");
    assert.ok(!("user_profile" in listed));
  });
});
