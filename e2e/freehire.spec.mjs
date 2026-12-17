import { test, expect } from "./support/fixtures.mjs";
import { listing, startCatalogueScan } from "./support/catalogue.mjs";

test("connection errors, key removal, and source settings survive the right transitions", async ({ page, request, provider }) => {
  provider.on("GET", "/auth/me", ({ headers }) =>
    headers.authorization === "Bearer fixture-key"
      ? { data: { email: "casey@example.test" } }
      : { status: 401, detail: "Invalid fixture key" });

  await page.goto("/#/settings/freehire");
  const key = page.getByLabel("API key", { exact: true });
  const sync = page.getByRole("button", { name: "Sync now" });
  await expect(sync).toBeDisabled();
  await expect(page.getByRole("switch", { name: "Push CV" })).toBeDisabled();
  await key.fill("wrong-key");
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByRole("alert")).toHaveText("Invalid fixture key");
  await expect(sync).toBeDisabled();
  await key.fill("fixture-key");
  await page.getByRole("button", { name: "Test connection" }).click();
  await expect(page.getByText("Connected as casey@example.test")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sync).toBeEnabled();
  await page.reload();
  await expect(page.getByLabel("API key (saved)")).toHaveValue("");
  const publicSettings = await (await request.get("/api/freehire/settings")).text();
  expect(publicSettings).not.toContain("fixture-key");

  await page.getByRole("switch", { name: "Job source" }).click();
  await page.getByRole("button", { name: "Save capabilities" }).click();
  await expect(page.getByText("Capabilities saved")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("switch", { name: "Job source" })).not.toBeChecked();
  await page.getByRole("button", { name: "Remove key" }).click();
  await expect(sync).toBeDisabled();
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove key" })).toHaveCount(0);
  await expect(sync).toBeDisabled();
  await page.getByRole("button", { name: "Discover", exact: true }).click();
  await startCatalogueScan(page, "compiler");
  await expect(page.getByText(/freehire job source is disabled/i).first()).toBeVisible();
  expect(provider.requests.map(r => r.key)).toEqual(["GET /api/v1/auth/me", "GET /api/v1/auth/me"]);
});

test("Discover passes the filters to Freehire and a repeat scan keeps one inbox job", async ({ page, provider }) => {
  provider.on("GET", "/jobs/search", ({ query }) => {
    expect(query).toMatchObject({ q: "compiler", countries: "US", limit: "10" });
    return { data: [listing], meta: { total: 1 } };
  });
  await page.goto("/#/discover");
  for (const added of [1, 0]) {
    await startCatalogueScan(page, "compiler");
    await expect(page.getByText(`Found 1 · Added ${added}`, { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /^History/ }).click();
  }
  expect(provider.requests).toHaveLength(2);
  await page.getByRole("button", { name: "Pipeline", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Inbox 1", exact: true })).toBeVisible();
  const jobs = page.getByRole("region", { name: "Company grouped applications" });
  await expect(jobs.getByRole("checkbox", { name: "Select Compiler Engineer" })).toHaveCount(1);
  await expect(jobs.getByRole("button", { name: "Compiler Engineer Remote, US" })).toBeVisible();
});

test("manual sync imports a base CV and profile, then resolves a conflicting edit", async ({ page, request, provider }) => {
  let revision = 1;
  provider.on("GET", "/me/cvs/bases", () => ({ data: [{ id: "other" }, { id: "default", is_default: true }] }));
  provider.on("GET", "/me/cvs/default", () => ({
    data: { id: "default", updated_at: `2026-12-0${revision}`, document: {
      summary: `Remote revision ${revision}`,
      experience: [{ company: "Base Company", role: "Engineer", start: { year: 2024, month: 3 } }],
    } },
  }));
  provider.on("GET", "/me/profile/export", () => ({ data: { about: { headline: "Compiler developer" }, profile: { skills: ["Rust"] } } }));
  provider.on("GET", "/me/tracking", () => ({ data: [], meta: { total: 0 } }));
  await expect(await request.put("/api/profile", { data: { email: "keep@example.test" } })).toBeOK();

  await page.goto("/#/settings/freehire");
  await page.getByLabel("API key", { exact: true }).fill("fixture-key");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  const sync = page.getByRole("button", { name: "Sync now" });
  await sync.click();
  await expect(page.getByText(/Sync done: 2 pulled, 0 pushed, 0 conflicts/)).toBeVisible();
  const { profile } = await (await request.get("/api/profile")).json();
  expect(profile).toMatchObject({ email: "keep@example.test", headline: "Compiler developer", background: { skills: ["Rust"] } });
  const { master } = await (await request.get("/api/cv/master")).json();
  expect(master.summary).toBe("Remote revision 1");
  expect(master.headline).toBe("Compiler developer");
  expect(master.skills.flatMap(group => group.items)).toEqual(["Rust"]);
  expect(master.experience[0].start).toBe("2024-03");
  await expect(await request.put("/api/cv/master", { data: { ...master, summary: "Local edit" } })).toBeOK();
  revision++;
  await sync.click();
  const conflict = page.getByRole("listitem").filter({ hasText: "Local edit" });
  await expect(conflict).toContainText("Remote revision 2");
  await conflict.getByRole("button", { name: "Use freehire" }).click();
  await expect(page.getByText("No open conflicts.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No open conflicts.")).toBeVisible();
  await sync.click();
  await expect(page.getByText(/Sync done: 0 pulled, 0 pushed, 0 conflicts/)).toBeVisible();
  expect(provider.requests.every(r => r.headers.authorization === "Bearer fixture-key")).toBe(true);
  await page.getByRole("button", { name: "CVs", exact: true }).click();
  await page.getByRole("tab", { name: "Master CV" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Summary", { exact: true })).toHaveValue("Remote revision 2");
});

test("editing a saved Freehire schedule restores its filters", async ({ page }) => {
  await page.goto("/#/discover/schedules");
  await page.getByRole("button", { name: "New schedule" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Morning roles");
  await dialog.getByLabel("Scan type").selectOption("freehire");
  await dialog.getByLabel("Query", { exact: true }).fill("compiler");
  await dialog.getByLabel("Category").fill("software_engineering,backend");
  await dialog.getByLabel("Countries").fill("CA");
  await dialog.getByLabel("Work mode").fill("remote");
  await dialog.getByLabel("Seniority").fill("senior");
  await dialog.getByLabel("Rank by").selectOption("posted_at");
  await dialog.getByLabel("Hide seen jobs").click();
  await dialog.getByLabel("Posted within").press("Home");
  await dialog.getByRole("button", { name: "Add schedule" }).click();
  const row = page.getByRole("row").filter({ hasText: "Morning roles" });
  await expect(row).toBeVisible();
  await page.reload();
  await row.getByRole("button", { name: "Edit" }).click();
  await expect(dialog.getByLabel("Scan type")).toHaveValue("freehire");
  await expect(dialog.getByLabel("Query", { exact: true })).toHaveValue("compiler");
  await expect(dialog.getByLabel("Category")).toHaveValue("software_engineering,backend");
  await expect(dialog.getByLabel("Countries")).toHaveValue("CA");
  await expect(dialog.getByLabel("Work mode")).toHaveValue("remote");
  await expect(dialog.getByLabel("Seniority")).toHaveValue("senior");
  await expect(dialog.getByLabel("Rank by")).toHaveValue("posted_at");
  await expect(dialog.getByLabel("Hide seen jobs")).toBeChecked();
  await expect(dialog.getByLabel("Posted within")).toHaveValue("1");
});

test("filtering an imported job syncs it as saved and keeps its local stage on the next sync", async ({ page, provider, request }) => {
  const path = "/jobs/" + listing.public_slug;
  provider.on("GET", "/me/tracking", () => ({
    data: [{ job: listing, saved: true, stage: null }], meta: { total: 1 },
  }));
  provider.on("POST", path + "/save", () => ({ data: {} }));
  provider.on("DELETE", path + "/stage", () => ({ data: {} }));
  provider.on("PATCH", path + "/track", ({ body }) => {
    expect(body).toEqual({ notes: "" });
    return { data: {} };
  });
  await expect(await request.put("/api/freehire/settings", { data: {
    apiKey: "fixture-key", capabilities: { pullProfile: false, pushProfile: false, pullCv: false },
  } })).toBeOK();

  await page.goto("/#/settings/freehire");
  const sync = page.getByRole("button", { name: "Sync now" });
  await sync.click();
  await expect(page.getByText(/Sync done: 1 pulled, 0 pushed, 0 conflicts/)).toBeVisible();
  await page.getByRole("button", { name: "Pipeline", exact: true }).click();
  await page.getByRole("button", { name: /Compiler Engineer Remote/ }).click();
  await page.getByRole("button", { name: /^Filtered Y$/ }).click();
  const filtered = page.getByRole("tab", { name: "Filtered 1", exact: true });
  await filtered.click();
  await expect(page.getByRole("checkbox", { name: "Select Compiler Engineer" })).toBeVisible();

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "freehire", exact: true }).click();
  await sync.click();
  await expect(page.getByText(/Sync done: 0 pulled, 1 pushed, 0 conflicts/)).toBeVisible();
  await sync.click();
  await expect(page.getByText(/Sync done: 0 pulled, 0 pushed, 0 conflicts/)).toBeVisible();
  expect(provider.requests.filter(r => !r.key.startsWith("GET")).map(r => r.key)).toEqual([
    "POST /api/v1" + path + "/save", "DELETE /api/v1" + path + "/stage", "PATCH /api/v1" + path + "/track",
  ]);
  await page.getByRole("button", { name: "Pipeline", exact: true }).click();
  await filtered.click();
  await expect(page.getByRole("checkbox", { name: "Select Compiler Engineer" })).toBeVisible();
});
