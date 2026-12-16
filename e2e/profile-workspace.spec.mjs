import { test, expect } from "./support/fixtures.mjs";

test("Profile groups details, master CV and job preferences with one editor for career facts", async ({ page, request }) => {
  await expect(await request.put("/api/profile", { data: {
    firstName: "Ada", email: "ada@example.test", headline: "Engineer",
    background: { currentTitle: "Developer", skills: ["Rust"], education: [{ school: "Example University" }] },
  } })).toBeOK();
  await page.goto("/#/profile");
  const tabs = page.getByRole("tablist", { name: "Profile workspace" });
  await expect(tabs).toBeVisible();
  await expect(page.getByLabel("First name", { exact: true })).toHaveValue("Ada");
  await expect(page.getByLabel("Headline", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("School", { exact: true })).toHaveCount(0);
  await tabs.getByRole("tab", { name: "Master CV", exact: true }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Expand Example University", exact: true }).click();
  await expect(page.getByLabel("School", { exact: true })).toHaveValue("Example University");
  await page.getByLabel("Headline", { exact: true }).fill("Staff Engineer");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await tabs.getByRole("tab", { name: "Job preferences", exact: true }).click();
  await expect(page.getByLabel(/Minimum salary/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Profile", exact: true })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("tab", { name: "Details", exact: true }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("ada@example.test");
  const state = await (await request.get("/api/profile")).json();
  expect(state.profile.headline).toBe("Staff Engineer");
  expect(state.profile.background.skills).toEqual(["Rust"]);
  await page.reload();
  await expect(tabs.getByRole("tab", { name: "Details", exact: true })).toHaveAttribute("aria-selected", "true");
});
