import { test, expect } from "./support/fixtures.mjs";

test("career facts are edited in CVs and job preferences live in Discover", async ({ page, request }) => {
  await expect(await request.put("/api/profile", { data: {
    firstName: "Ada", email: "ada@example.test", headline: "Engineer",
    background: { currentTitle: "Developer", skills: ["Rust"], education: [{ school: "Example University" }] },
  } })).toBeOK();
  await page.goto("/#/profile");
  const dock = page.getByRole("navigation", { name: "Primary" });
  await expect(page.getByLabel("First name", { exact: true })).toHaveValue("Ada");
  await expect(page.getByLabel("Headline", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("School", { exact: true })).toHaveCount(0);
  await dock.getByRole("button", { name: "CVs", exact: true }).click();
  await page.getByRole("tab", { name: "Master CV", exact: true }).click();
  await expect(dock.getByRole("button", { name: "CVs", exact: true })).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("button", { name: "Expand Example University", exact: true }).click();
  await expect(page.getByLabel("School", { exact: true })).toHaveValue("Example University");
  await page.getByLabel("Headline", { exact: true }).fill("Staff Engineer");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await dock.getByRole("button", { name: "Discover", exact: true }).click();
  await page.getByRole("tab", { name: "Job preferences", exact: true }).click();
  await expect(page.getByLabel(/Minimum salary/)).toBeVisible();
  await expect(dock.getByRole("button", { name: "Discover", exact: true })).toHaveAttribute("aria-current", "page");
  await dock.getByRole("button", { name: "Profile", exact: true }).click();
  await page.getByRole("tab", { name: "Contact & links", exact: true }).click();
  await expect(page.getByLabel("Email", { exact: true })).toHaveValue("ada@example.test");
  const state = await (await request.get("/api/profile")).json();
  expect(state.profile.headline).toBe("Staff Engineer");
  expect(state.profile.background.skills).toEqual(["Rust"]);
  await page.goto("/#/preferences");
  await expect(page.getByRole("tab", { name: "Job preferences", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("profile tabs keep drafts, and saved links open the right section at narrow widths", async ({ page }) => {
  await page.setViewportSize({ width: 414, height: 850 });
  await page.goto("/#/profile/links");
  const sections = page.getByRole("tablist", { name: "Profile sections" });
  await expect(sections.getByRole("tab", { name: "Contact & links" })).toHaveAttribute("aria-selected", "true");
  await page.getByLabel("LinkedIn", { exact: true }).fill("https://linkedin.example/ada");
  await sections.getByRole("tab", { name: "Personal" }).click();
  const personal = page.getByRole("tabpanel", { name: "Personal" });
  await expect(personal.getByLabel("First name", { exact: true })).toBeVisible();
  await expect(page.getByLabel("LinkedIn", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.reload();
  await sections.getByRole("tab", { name: "Contact & links" }).click();
  await expect(page.getByLabel("LinkedIn", { exact: true })).toHaveValue("https://linkedin.example/ada");
  await page.goto("/#/profile/selfid");
  await expect(sections.getByRole("tab", { name: "Applications" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Voluntary self-identification" })).toBeInViewport();

  await sections.getByRole("tab", { name: "Answers" }).click();
  await expect(page.getByRole("button", { name: "Add answer", exact: true })).toBeVisible();
  await sections.getByRole("tab", { name: "Memory" }).click();
  await expect(page.getByLabel("Search memory", { exact: true })).toBeVisible();
});
