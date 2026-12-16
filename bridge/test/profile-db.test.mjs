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

  it("derives the public location from the address unless there is an override", () => {
    const { setProfile } = profile;
    assert.equal(setProfile({ address: { city: "Detroit", region: "MI" } }).location, "Detroit, MI");
    assert.equal(setProfile({ address: { city: "Ann Arbor" } }).location, "Ann Arbor, MI");
    assert.equal(setProfile({ location: "Metro Detroit" }).location, "Metro Detroit");
    assert.equal(setProfile({ address: { city: "Detroit" } }).location, "Metro Detroit");
    assert.equal(setProfile({ location: "" }).location, "Detroit, MI");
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

  it("normalizes the v2 sections and migrates flat location", () => {
    const p = profile.normalizeProfile({
      firstName: "Ada",
      address: { city: "London", region: "UK", junk: "x" },
      authorization: { requiresSponsorship: "yes", status: "f1-opt" },
      background: { education: [{ school: "UCL" }, {}], skills: ["Go", "", "Rust"] },
      selfId: { gender: "Prefer not to say" },
      links: [{ label: "Blog", url: "https://a.dev" }, { label: "", url: "" }],
      answers: [{ question: "Why us?", answer: "Mission" }],
    });
    assert.equal(p.version, 2);
    assert.equal(p.location, "London, UK");
    assert.equal(p.authorization.requiresSponsorship, "yes");
    assert.equal(p.authorization.status, "f1-opt");
    assert.equal("junk" in p.address, false);
    assert.equal(p.background.education.length, 1);
    assert.deepEqual(p.background.skills, ["Go", "Rust"]);
    assert.equal(p.links.length, 1);
    assert.equal(p.answers[0].id, "a1");
    assert.equal(p.selfId.gender, "Prefer not to say");
  });

  it("deep-merges nested sections and validates links and dates", () => {
    profile.setProfile({ authorization: { requiresSponsorship: "yes" } });
    const merged = profile.setProfile({ authorization: { authorizedToWork: "yes" } });
    assert.equal(merged.authorization.requiresSponsorship, "yes");
    assert.equal(merged.authorization.authorizedToWork, "yes");
    assert.throws(
      () => profile.setProfile({ links: [{ label: "x", url: "nope" }] }),
      /must start with http/,
    );
    assert.throws(
      () => profile.setProfile({ authorization: { expiry: "next year" } }),
      /YYYY-MM-DD/,
    );
  });

  it("tracks resumable onboarding progress and completeness", () => {
    assert.equal(profile.getProfileState().onboardingStep, 0);
    profile.setOnboardingStep(3);
    assert.equal(profile.getProfileState().onboardingStep, 3);
    profile.completeOnboarding();
    assert.equal(profile.getProfileState().onboardingStep, 0);
    assert.equal(profile.profileCompleteness({}), 0);
    assert.ok(profile.profileCompleteness({ firstName: "A", lastName: "B", email: "a@b.co" }) > 0);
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

describe("master CV is the source for application career facts", () => {
  let env;
  before(async () => {
    env = await withTempDataRoot();
    const { ensureDataLayout } = await import("../paths.mjs");
    await ensureDataLayout();
  });
  after(async () => { await env.cleanup(); });

  it("preserves legacy facts until a master is saved, then ignores stale profile copies", async () => {
    const { getProfile, setProfile } = await import("../profile.mjs");
    const { emptyMaster, writeMaster, seedMasterFromProfile } = await import("../cv-master.mjs");
    setProfile({ firstName: "Ada", headline: "Old headline", bio: "Old summary", background: { currentTitle: "Old role", skills: ["Old skill"], education: [{ school: "Old school" }], yearsExperience: "5", desiredSalary: "120000" } });
    const seed = seedMasterFromProfile(getProfile());
    assert.equal(seed.headline, "Old headline");
    assert.equal(seed.education[0].school, "Old school");
    await writeMaster({ ...emptyMaster(), headline: "Engineer", summary: "Builds tools", experience: [{ role: "Staff engineer", company: "Acme", current: true }], skills: [{ category: "Languages", items: ["Rust", "SQL"] }], education: [{ school: "New school", degree: "BS" }] });
    const p = getProfile();
    assert.equal(p.headline, "Engineer");
    assert.equal(p.bio, "Builds tools");
    assert.equal(p.background.currentTitle, "Staff engineer");
    assert.equal(p.background.currentCompany, "Acme");
    assert.deepEqual(p.background.skills, ["Rust", "SQL"]);
    assert.equal(p.background.education[0].school, "New school");
    // A whole-profile save from an already open Details page cannot revert the master.
    const saved = setProfile({ headline: "Stale", email: "ada@example.test", background: { skills: ["Stale"] } });
    assert.equal(saved.headline, "Engineer");
    assert.deepEqual(saved.background.skills, ["Rust", "SQL"]);
    assert.equal(saved.email, "ada@example.test");
    assert.equal(saved.background.yearsExperience, "5");
    assert.equal(saved.background.desiredSalary, "120000");
    // Intentional removal must not resurrect legacy education or skills.
    await writeMaster(emptyMaster());
    assert.deepEqual(getProfile().background.education, []);
    assert.deepEqual(getProfile().background.skills, []);
    assert.equal(getProfile().background.currentTitle, "");
    assert.equal(getProfile().bio, "");
  });
});
