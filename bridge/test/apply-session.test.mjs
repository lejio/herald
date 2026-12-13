import test from "node:test";
import assert from "node:assert/strict";
import {
  ApplyError,
  assertHttpUrl,
  classifySubmitOutcome,
  createApplyManager,
  findApplyEntry,
  matchProfileValue,
  readSubmitOutcome,
  scanApplicationForm,
  verifyFill,
} from "../apply-session.mjs";

const PROFILE = {
  firstName: "Ada",
  middleName: "",
  lastName: "Lovelace",
  email: "ada@example.com",
  phone: "555-0100",
  website: "https://ada.dev",
  linkedin: "https://linkedin.com/in/ada",
  github: "https://github.com/ada",
  location: "London",
};

function field(index, kind, label, over = {}) {
  return {
    index,
    kind,
    label,
    name: label.toLowerCase().replace(/\W+/g, "_"),
    required: false,
    value: kind === "checkbox" ? false : "",
    ...over,
  };
}

/** Scripted stand-in for a puppeteer Page. */
function makeFakePage(model) {
  const log = { clicks: [], submitClicks: 0, typed: [], gotos: [], closed: false };
  let lastSel = null;
  const fieldFor = (sel) => {
    const m = /data-px-field="(\d+)"/.exec(String(sel));
    return m ? model.fields.find((f) => f.index === Number(m[1])) : null;
  };
  const page = {
    log,
    async goto(url) {
      log.gotos.push(url);
    },
    async evaluate(fn, ...args) {
      if (fn === scanApplicationForm) {
        return {
          fields: model.fields.map((f) => ({ ...f })),
          submit: model.submit ?? null,
          title: model.title ?? "Apply",
          url: model.url ?? "https://jobs.example.com/apply",
          viewport: { w: 1280, h: 720 },
        };
      }
      if (fn === findApplyEntry) {
        return model.entry ?? { frameSrc: null, href: null, hasControl: false };
      }
      if (fn === readSubmitOutcome) {
        return model.outcome ?? { url: model.url ?? "", text: "", invalid: [] };
      }
      if (fn === verifyFill) {
        return { mismatches: [], requiredEmpty: [], unverified: [], filesMissing: [] };
      }
      const src = fn.toString();
      if (src.includes("data-px-submit")) {
        log.submitClicks += 1;
        return;
      }
      if (typeof args[0] === "string" && args[0].includes("data-px-field")) {
        lastSel = args[0];
        const f = fieldFor(args[0]);
        if (f && f.kind === "checkbox") f.value = Boolean(args[1]);
        if (f && f.kind === "radio") f.value = args[1];
        if (f && src.includes("value = \"\"")) f.value = "";
        if (f && f.kind === "date") f.value = args[1];
      }
    },
    async select(sel, value) {
      fieldFor(sel).value = value;
    },
    async screenshot() {
      if (!model.screenshot) {
        throw new Error("Page.captureScreenshot requires a build with the render feature");
      }
      return "ZmFrZQ==";
    },
    keyboard: {
      async sendCharacter(text) {
        log.typed.push(text);
        const f = fieldFor(lastSel);
        if (f) f.value = text;
      },
      async type(text) {
        log.typed.push(text);
      },
      async press() {},
    },
    mouse: {
      async click(x, y) {
        log.clicks.push([x, y]);
      },
    },
    async type(_sel, text) {
      log.typed.push(text);
    },
    async $(sel) {
      const f = fieldFor(sel);
      if (!f) return null;
      return {
        async uploadFile(path) {
          log.uploads = (log.uploads || 0) + 1;
          log.uploadPath = path;
          const base = String(path).split(/[/\\]/).pop() || "cv.pdf";
          f.value = model.uploadName || base;
        },
        async dispose() {},
      };
    },
  };
  return page;
}

function makeManager(model, over = {}) {
  const page = makeFakePage(model);
  const calls = { start: 0, stop: 0, openPage: 0, pageClosed: 0 };
  let active = null;
  const manager = createApplyManager({
    startSession: async () => {
      calls.start += 1;
      active = {};
    },
    stopSession: async () => {
      calls.stop += 1;
      active = null;
    },
    getSession: () => active,
    openPage: async () => {
      calls.openPage += 1;
      return {
        page,
        close: async () => {
          calls.pageClosed += 1;
        },
      };
    },
    getProfile: () => PROFILE,
    sleep: async () => {},
    idleMs: 60_000,
    ...over,
  });
  return { manager, page, calls, setActive: (v) => (active = v) };
}

const standardModel = () => ({
  submit: "Submit application",
  fields: [
    field(0, "text", "First name", { required: true }),
    field(1, "text", "Last name"),
    field(2, "email", "Email", { required: true }),
    field(3, "select", "Country", {
      options: [
        { value: "", label: "Choose" },
        { value: "ca", label: "Canada" },
      ],
    }),
    field(4, "file", "Resume", { unsupported: true }),
    field(5, "checkbox", "I agree"),
  ],
});

test("assertHttpUrl only allows http(s) links", () => {
  assert.equal(assertHttpUrl("https://jobs.example.com/a"), "https://jobs.example.com/a");
  for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,x", "not a url", ""]) {
    assert.throws(() => assertHttpUrl(bad), ApplyError, bad);
  }
});

test("matchProfileValue maps common application labels", () => {
  const m = (kind, label, extra = {}) => matchProfileValue({ kind, label, name: "", ...extra }, PROFILE);
  assert.equal(m("text", "First name"), "Ada");
  assert.equal(m("text", "Last Name"), "Lovelace");
  assert.equal(m("text", "Full name"), "Ada Lovelace");
  assert.equal(m("email", "Email address"), "ada@example.com");
  assert.equal(m("tel", "Phone"), "555-0100");
  assert.equal(m("text", "LinkedIn Profile"), PROFILE.linkedin);
  assert.equal(m("text", "GitHub"), PROFILE.github);
  assert.equal(m("url", "Portfolio / Website"), PROFILE.website);
  assert.equal(m("text", "Current location"), "London");
  assert.equal(m("text", "", { name: "first_name" }), "Ada");
  // No safe match: never guess for open-ended questions or non-text controls.
  assert.equal(m("textarea", "Why do you want to work here?"), "");
  assert.equal(m("file", "Resume"), "");
  assert.equal(m("select", "Country"), "");
  assert.equal(m("checkbox", "Email me updates"), "");
});

const PROFILE_V2 = {
  ...PROFILE,
  preferredName: "Addie",
  pronouns: "she/her",
  portfolio: "https://ada.dev",
  willingToRelocate: "yes",
  address: { line1: "1 Main St", line2: "Apt 4", city: "Boston", region: "MA", postalCode: "02110", country: "United States" },
  authorization: { authorizedToWork: "yes", requiresSponsorship: "no", futureSponsorship: "yes", startDate: "2026-06-01", noticePeriod: "2 weeks" },
  background: {
    currentTitle: "Engineer",
    currentCompany: "Analytical Engines",
    yearsExperience: "5",
    desiredSalary: "$120,000",
    workMode: "hybrid",
    education: [{ school: "UCL", degree: "B.S.", field: "Math", graduation: "2026-05", gpa: "3.9" }],
    skills: [],
  },
  selfId: { gender: "woman", race: "asian", hispanic: "no", veteran: "not-veteran", disability: "decline", lgbtq: "decline", citizenship: "India" },
  answers: [{ id: "a1", question: "Why do you want to work here?", answer: "Mission fit." }],
};

const opts = (...labels) => labels.map((label, i) => ({ value: `v${i}`, label }));
const choice = (kind, label, options) => ({ kind, label, name: "", options });

test("matchProfileValue answers text questions from the v2 profile", () => {
  const m = (kind, label) => matchProfileValue({ kind, label, name: "" }, PROFILE_V2);
  assert.equal(m("text", "Preferred name"), "Addie");
  assert.equal(m("text", "City"), "Boston");
  assert.equal(m("text", "State / Province"), "MA");
  assert.equal(m("text", "Zip / Postal code"), "02110");
  assert.equal(m("text", "Street address"), "1 Main St");
  assert.equal(m("text", "Address line 2"), "Apt 4");
  assert.equal(m("text", "Current company"), "Analytical Engines");
  assert.equal(m("text", "Current job title"), "Engineer");
  assert.equal(m("text", "University"), "UCL");
  assert.equal(m("url", "Portfolio"), "https://ada.dev");
  assert.equal(m("number", "Years of experience"), "5");
  assert.equal(m("number", "Desired salary"), "120000");
  assert.equal(m("date", "Earliest start date"), "2026-06-01");
  assert.equal(m("textarea", "Why do you want to work at our company?"), "Mission fit.");
  assert.equal(m("textarea", "Describe a hard bug"), "");
});

test("matchProfileValue picks the right option for sponsorship and authorization", () => {
  const m = (label, ...labels) => {
    const options = opts(...labels);
    const v = matchProfileValue(choice("radio", label, options), PROFILE_V2);
    return options.find((o) => o.value === v)?.label ?? "";
  };
  assert.equal(m("Will you now or in the future require sponsorship?", "Yes", "No"), "Yes");
  assert.equal(m("Do you currently require sponsorship?", "Yes", "No"), "No");
  assert.equal(m("Do you require visa sponsorship?", "Yes", "No"), "No");
  assert.equal(m("Will you require sponsorship in the future?", "Yes", "No"), "Yes");
  assert.equal(m("Are you legally authorized to work in the United States?", "Yes", "No"), "Yes");
  assert.equal(m("Are you willing to relocate?", "Yes", "No"), "Yes");
  // A select with a placeholder never picks the placeholder.
  const sel = choice("select", "Require sponsorship?", [
    { value: "", label: "Select..." },
    { value: "y", label: "Yes, I will need sponsorship" },
    { value: "n", label: "No, I will not need sponsorship" },
  ]);
  assert.equal(matchProfileValue(sel, PROFILE_V2), "n");
});

test("matchProfileValue maps voluntary self-ID to the option labels", () => {
  const m = (label, ...labels) => {
    const options = opts(...labels);
    const v = matchProfileValue(choice("select", label, options), PROFILE_V2);
    return options.find((o) => o.value === v)?.label ?? "";
  };
  assert.equal(m("Gender", "Male", "Female", "Non-binary", "Decline to self-identify"), "Female");
  assert.equal(m("Race", "White", "Asian", "Black or African American", "I don't wish to answer"), "Asian");
  assert.equal(m("Are you Hispanic/Latino?", "Yes", "No", "Decline to self-identify"), "No");
  assert.equal(
    m("Veteran status", "I am a protected veteran", "I am not a protected veteran", "I don't wish to answer"),
    "I am not a protected veteran",
  );
  assert.equal(
    m("Disability status", "Yes, I have a disability", "No, I do not have a disability", "I do not want to answer"),
    "I do not want to answer",
  );
  // No data -> no guess.
  const none = choice("select", "Gender", opts("Male", "Female"));
  assert.equal(matchProfileValue(none, { ...PROFILE_V2, selfId: {} }), "");
});

test("classifySubmitOutcome distinguishes success, blocked and unconfirmed", () => {
  assert.equal(
    classifySubmitOutcome({
      before: "https://x/apply",
      outcome: { url: "https://x/apply", text: "Thank you for applying!", invalid: [] },
    }).outcome,
    "submitted",
  );
  const blocked = classifySubmitOutcome({
    before: "https://x/apply",
    outcome: { url: "https://x/apply", text: "", invalid: ["Email"] },
  });
  assert.equal(blocked.outcome, "blocked");
  assert.match(blocked.message, /Email/);
  assert.equal(
    classifySubmitOutcome({
      before: "https://x/apply",
      outcome: { url: "https://x/apply", text: "Hello", invalid: [] },
    }).outcome,
    "unconfirmed",
  );
  assert.equal(
    classifySubmitOutcome({
      before: "https://x/apply",
      outcome: { url: "https://x/done", text: "", invalid: [] },
    }).outcome,
    "unconfirmed",
  );
});

test("start opens the page, detects fields and reports screenshot capability", async () => {
  const { manager, page, calls } = makeManager({ ...standardModel(), screenshot: false });
  const s = await manager.start({ jobId: 9, url: "https://jobs.example.com/9" });
  assert.equal(s.status, "ready");
  assert.equal(s.jobId, 9);
  assert.equal(s.fields.length, 6);
  assert.equal(s.submitLabel, "Submit application");
  assert.equal(s.capabilities.screenshot, false);
  assert.deepEqual(page.log.gotos, ["https://jobs.example.com/9"]);
  assert.equal(calls.start, 1);
  assert.equal(await manager.frame(s.id), null);
  await manager.closeAll();

  const withShots = makeManager({ ...standardModel(), screenshot: true });
  const s2 = await withShots.manager.start({ url: "https://jobs.example.com/9" });
  assert.equal(s2.capabilities.screenshot, true);
  const f = await withShots.manager.frame(s2.id);
  assert.equal(f.frame, "ZmFrZQ==");
  assert.deepEqual([f.width, f.height], [1280, 720]);
  await withShots.manager.closeAll();
});

test("start rejects non-http URLs and a busy browser without launching anything", async () => {
  const { manager, calls, setActive } = makeManager(standardModel());
  await assert.rejects(() => manager.start({ url: "javascript:alert(1)" }), (e) => e.status === 400);
  setActive({ verifying: true });
  await assert.rejects(
    () => manager.start({ url: "https://jobs.example.com/1" }),
    (e) => e.status === 409 && e.code === "APPLY_BUSY",
  );
  assert.equal(calls.start, 0);
  assert.equal(calls.openPage, 0);
});

test("starting a second session replaces the first", async () => {
  const { manager, calls } = makeManager(standardModel());
  const a = await manager.start({ url: "https://jobs.example.com/1" });
  const b = await manager.start({ url: "https://jobs.example.com/2" });
  assert.notEqual(a.id, b.id);
  assert.equal(calls.pageClosed, 1);
  assert.throws(() => manager.state(a.id), (e) => e.status === 404);
  assert.ok(manager.state(b.id));
  assert.equal(manager._sessions.size, 1);
  await manager.closeAll();
});

test("concurrent starts are serialized instead of colliding", async () => {
  const { manager } = makeManager(standardModel());
  const [a, b] = await Promise.all([
    manager.start({ url: "https://jobs.example.com/1" }),
    manager.start({ url: "https://jobs.example.com/2" }),
  ]);
  assert.notEqual(a.id, b.id);
  assert.equal(manager._sessions.size, 1);
  await manager.closeAll();
});

test("reports no_form when nothing fillable is found", async () => {
  const { manager } = makeManager({ fields: [], submit: null });
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  assert.equal(s.status, "no_form");
  assert.match(s.message, /original/i);
  assert.equal(s.fields.length, 0);
  await manager.closeAll();
});

test("follows an embedded ATS frame when the page has no form", async () => {
  const model = { fields: [], submit: null, entry: { frameSrc: "https://boards.greenhouse.io/embed/job_app?token=1", href: null, hasControl: false } };
  const { manager, page } = makeManager(model);
  await manager.start({ url: "https://company.com/careers/1" });
  assert.deepEqual(page.log.gotos, [
    "https://company.com/careers/1",
    "https://boards.greenhouse.io/embed/job_app?token=1",
  ]);
  await manager.closeAll();
});

test("setField fills supported controls and refuses files and bad options", async () => {
  const { manager } = makeManager(standardModel());
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  let st = await manager.setField(s.id, 0, "Grace");
  assert.equal(st.fields[0].value, "Grace");
  st = await manager.setField(s.id, 3, "ca");
  assert.equal(st.fields[3].value, "ca");
  st = await manager.setField(s.id, 5, true);
  assert.equal(st.fields[5].value, true);
  await assert.rejects(() => manager.setField(s.id, 4, "x"), (e) => e.status === 400 && /file/i.test(e.message));
  await assert.rejects(() => manager.setField(s.id, 3, "zz"), (e) => e.status === 400);
  await assert.rejects(() => manager.setField(s.id, 99, "x"), (e) => e.status === 400);
  await manager.closeAll();
});

test("uploadResume attaches via CDP for résumé-labelled fields", async () => {
  const model = standardModel();
  model.fields[4].unsupported = false;
  const { manager, page } = makeManager(model, {
    getResume: async () => ({ name: "cv.pdf", mime: "application/pdf", base64: Buffer.from("%PDF").toString("base64") }),
  });
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  const st = await manager.uploadResume(s.id, 4);
  assert.equal(st.fields[4].value, "Ada-Lovelace-CV.pdf");
  assert.match(String(page.log.uploadPath), /Ada-Lovelace-CV\.pdf$/);
  assert.equal(page.log.uploads, 1);
  assert.equal(st.capabilities.upload, true);

  model.fields[4].label = "Cover letter";
  model.fields[4].value = "";
  await manager.refresh(s.id);
  await assert.rejects(
    () => manager.uploadResume(s.id, 4),
    (e) => e.code === "NOT_RESUME" || /résumé|resume/i.test(e.message),
  );
  await manager.closeAll();
});

test("fillFromProfile fills only empty, matching fields and never overwrites", async () => {
  const model = standardModel();
  model.fields[1].value = "Already";
  const { manager } = makeManager(model);
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  const res = await manager.fillFromProfile(s.id);
  assert.equal(res.filled, 2); // first name + email
  assert.equal(res.fields[0].value, "Ada");
  assert.equal(res.fields[1].value, "Already");
  assert.equal(res.fields[2].value, "ada@example.com");
  await manager.closeAll();
});

test("submit requires explicit confirmation and never fires without it", async () => {
  const { manager, page } = makeManager(standardModel());
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  for (const arg of [undefined, {}, { confirm: false }, { confirm: "yes" }, { force: true }]) {
    await assert.rejects(
      () => manager.submit(s.id, arg),
      (e) => e.code === "CONFIRM_REQUIRED",
    );
  }
  assert.equal(page.log.submitClicks, 0);
  await manager.closeAll();
});

test("submit is blocked while required fields are empty unless forced", async () => {
  const { manager, page } = makeManager(standardModel());
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  const blocked = await manager.submit(s.id, { confirm: true });
  assert.equal(blocked.submitResult.outcome, "blocked");
  assert.deepEqual(blocked.submitResult.missing, ["First name", "Email"]);
  assert.equal(page.log.submitClicks, 0);

  await manager.fillFromProfile(s.id);
  const done = await manager.submit(s.id, { confirm: true });
  assert.equal(page.log.submitClicks, 1);
  assert.equal(done.submitResult.outcome, "unconfirmed");
  await manager.closeAll();
});

test("submit marks the session submitted only when the page confirms", async () => {
  const model = standardModel();
  model.outcome = { url: "https://jobs.example.com/apply", text: "Thank you for applying!", invalid: [] };
  const { manager } = makeManager(model);
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  await manager.fillFromProfile(s.id);
  const done = await manager.submit(s.id, { confirm: true });
  assert.equal(done.submitResult.outcome, "submitted");
  assert.equal(done.status, "submitted");
  await manager.closeAll();
});

test("refresh treats a vanished form as page submit (success card path)", async () => {
  const model = standardModel();
  model.url = "https://jobs.example.com/apply";
  model.outcome = {
    url: "https://jobs.example.com/thanks",
    text: "Thank you for applying!",
    invalid: [],
  };
  const { manager } = makeManager(model);
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  assert.equal(s.status, "ready");
  assert.ok(s.submitLabel);
  assert.ok(s.fields.length > 0);

  model.fields = [];
  model.submit = null;
  model.url = "https://jobs.example.com/thanks";

  const after = await manager.refresh(s.id);
  assert.equal(after.submitResult?.outcome, "submitted");
  assert.equal(after.status, "submitted");
  assert.equal(after.fields.length, 0);
  assert.equal(after.submitLabel, null);
  await manager.closeAll();
});

test("submit fails clearly when there is no submit control", async () => {
  const model = standardModel();
  model.submit = null;
  const { manager } = makeManager(model);
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  await assert.rejects(
    () => manager.submit(s.id, { confirm: true }),
    (e) => e.code === "NO_SUBMIT",
  );
  await manager.closeAll();
});

test("input forwards clicks, typing, keys and scroll, and validates them", async () => {
  const { manager, page } = makeManager(standardModel());
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  await manager.input(s.id, { type: "click", x: 10, y: 20 });
  await manager.input(s.id, { type: "type", text: "hello" });
  await manager.input(s.id, { type: "key", key: "Tab" });
  await manager.input(s.id, { type: "scroll", dy: 300 });
  assert.deepEqual(page.log.clicks, [[10, 20]]);
  assert.deepEqual(page.log.typed, ["hello"]);
  await assert.rejects(() => manager.input(s.id, { type: "click", x: "a", y: 1 }), (e) => e.status === 400);
  await assert.rejects(() => manager.input(s.id, { type: "type", text: "" }), (e) => e.status === 400);
  await assert.rejects(() => manager.input(s.id, { type: "nope" }), (e) => e.status === 400);
  await manager.closeAll();
});

test("close tears down the page and the Obscura session", async () => {
  const { manager, calls } = makeManager(standardModel());
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  assert.equal(manager.hasActive(), true);
  assert.equal(await manager.close(s.id), true);
  assert.equal(await manager.close(s.id), false);
  assert.equal(manager.hasActive(), false);
  assert.equal(calls.pageClosed, 1);
  assert.equal(calls.stop, 1);
  assert.throws(() => manager.state(s.id), (e) => e.status === 404);
});

test("idle sessions are torn down automatically", async () => {
  const { manager, calls } = makeManager(standardModel(), { idleMs: 25 });
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(manager.hasActive(), false);
  assert.equal(calls.stop, 1);
  assert.throws(() => manager.state(s.id), (e) => e.status === 404);
});

test("start failure cleans up the Obscura session", async () => {
  const { manager, calls } = makeManager(standardModel(), {
    openPage: async () => {
      throw new Error("boom");
    },
  });
  await assert.rejects(() => manager.start({ url: "https://jobs.example.com/1" }), /boom/);
  assert.equal(calls.start, 1);
  assert.equal(calls.stop, 1);
  assert.equal(manager.hasActive(), false);
});

test("visible mode launches a real window, skips Obscura, and reports visible", async () => {
  const model = standardModel();
  const page = makeFakePage({ ...model, screenshot: true });
  let brought = 0;
  page.bringToFront = async () => {
    brought += 1;
  };
  const launched = [];
  let closed = 0;
  const { manager, calls } = makeManager(model, {
    launchVisible: async (opts) => {
      launched.push(opts);
      return { page, close: async () => (closed += 1), onClosed: () => {} };
    },
  });
  const placement = { x: 1380, y: 80, width: 1000, height: 840 };
  const s = await manager.start({ url: "https://jobs.example.com/1", visible: true, placement });
  assert.equal(s.visible, true);
  assert.equal(s.notice, null);
  assert.equal(s.fields.length, 6);
  // The real window is the view: no screenshot preview, and it's brought forward.
  assert.equal(s.capabilities.screenshot, false);
  assert.equal(brought, 1);
  assert.deepEqual(launched, [{ placement }]);
  assert.equal(calls.start, 0);
  assert.equal(calls.openPage, 0);
  assert.equal(manager.hasActive(), true);
  assert.equal(manager.hasActiveObscura(), false);

  await manager.close(s.id);
  assert.equal(closed, 1);
  assert.equal(calls.stop, 0); // never started Obscura
});

test("visible mode reuses the Chrome window across job switches", async () => {
  const model = standardModel();
  const page = makeFakePage(model);
  const launched = [];
  let closed = 0;
  const { manager } = makeManager(model, {
    launchVisible: async (opts) => {
      launched.push(opts);
      return { page, close: async () => (closed += 1), onClosed: () => {} };
    },
  });
  const placement = { x: 1380, y: 80, width: 1000, height: 840 };
  const first = await manager.start({
    jobId: 1,
    url: "https://jobs.example.com/1",
    visible: true,
    placement,
  });
  const second = await manager.start({
    jobId: 2,
    url: "https://jobs.example.com/2",
    visible: true,
    placement,
  });
  assert.equal(launched.length, 1);
  assert.equal(closed, 0);
  assert.notEqual(first.id, second.id);
  assert.deepEqual(page.log.gotos, [
    "https://jobs.example.com/1",
    "https://jobs.example.com/2",
  ]);
  assert.equal(manager.hasActive(), true);

  await manager.close(second.id);
  assert.equal(closed, 1);
  assert.equal(manager.hasActive(), false);
});

test("visible mode doesn't conflict with a busy hidden browser", async () => {
  const model = standardModel();
  const { manager, setActive } = makeManager(model, {
    launchVisible: async () => ({ page: makeFakePage(model), close: async () => {}, onClosed: () => {} }),
  });
  setActive({ verifying: true });
  const s = await manager.start({ url: "https://jobs.example.com/1", visible: true });
  assert.equal(s.visible, true);
  await manager.closeAll();
});

test("visible mode falls back to hidden Obscura with a notice when no browser opens", async () => {
  const { manager, calls } = makeManager(standardModel(), {
    launchVisible: async () => {
      throw new Error("No Chrome-compatible browser found.");
    },
  });
  const s = await manager.start({ url: "https://jobs.example.com/1", visible: true });
  assert.equal(s.visible, false);
  assert.match(s.notice, /No Chrome-compatible browser found\. Using the hidden browser instead/);
  assert.equal(calls.start, 1);
  assert.equal(manager.hasActiveObscura(), true);
  await manager.closeAll();
});

test("closing the visible window ends the session", async () => {
  const model = standardModel();
  let fireClosed = () => {};
  const { manager } = makeManager(model, {
    launchVisible: async () => ({
      page: makeFakePage(model),
      close: async () => {},
      onClosed: (cb) => {
        fireClosed = cb;
      },
    }),
  });
  const s = await manager.start({ url: "https://jobs.example.com/1", visible: true });
  assert.equal(manager.hasActive(), true);
  fireClosed();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(manager.hasActive(), false);
  assert.throws(() => manager.state(s.id), (e) => e.status === 404);
});

test("hidden mode is still the default", async () => {
  const { manager, calls } = makeManager(standardModel());
  const s = await manager.start({ url: "https://jobs.example.com/1" });
  assert.equal(s.visible, false);
  assert.equal(calls.start, 1);
  await manager.closeAll();
});
