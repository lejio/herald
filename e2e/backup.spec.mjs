import { test, expect } from "./support/fixtures.mjs";

test("exports from Settings and restores from the first-run Welcome screen", async ({ app, page, request }) => {
  const profileUrl = app.bridgeURL + "/api/profile";
  const saved = await request.put(profileUrl, { data: { firstName: "Ada" } });
  expect(saved.ok()).toBe(true);

  await page.goto("/#/settings/data");
  await expect(page.getByRole("button", { name: "Restore from backup" })).toBeVisible();
  await page.evaluate(() => localStorage.setItem("px.theme", "dark"));
  const exportResponse = page.waitForResponse((res) => res.url().endsWith("/api/export"));
  await page.getByRole("button", { name: "Export backup" }).click();
  const exported = await exportResponse;
  expect(exported.ok(), await exported.text()).toBe(true);
  const { path } = await exported.json();
  await expect(page.getByRole("main").getByText(path, { exact: true })).toBeVisible();

  const reset = await request.post(app.bridgeURL + "/api/reset", { data: { scope: "everything" } });
  expect(reset.ok()).toBe(true);
  await page.evaluate(() => localStorage.setItem("px.theme", "light"));
  await page.reload();
  await expect(page.getByRole("button", { name: "Get started" })).toBeVisible();
  await page.getByLabel("Herald backup file").setInputFiles(path);

  const importResponse = page.waitForResponse((res) => res.url().endsWith("/api/import"));
  await page.getByRole("button", { name: "Restore backup", exact: true }).click();
  const restored = await importResponse;
  expect(restored.status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Data and reset" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("px.theme"))).toBe("dark");
  const profile = await (await request.get(profileUrl)).json();
  expect(profile).toMatchObject({ profile: { firstName: "Ada" }, onboardingCompleted: true });
});
