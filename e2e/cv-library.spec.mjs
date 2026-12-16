import { extractText } from "unpdf";
import { test, expect } from "./support/fixtures.mjs";

test("rebuilding an out-of-date CV updates its saved PDF in place", async ({ page, request }) => {
  await expect(await request.put("/api/cv/master", { data: { summary: "Previous revision." } })).toBeOK();
  const save = await request.post("/api/cv/save", { data: { label: "Systems CV" } });
  await expect(save).toBeOK();
  const { cv } = await save.json();
  await expect(await request.put("/api/cv/master", { data: { summary: "Rebuilt a storage engine." } })).toBeOK();

  await page.goto("/#/cvs/favourites");
  const card = page.getByRole("listitem").filter({ hasText: "Systems CV" });
  await expect(card.getByText("Out of date")).toBeVisible();
  await card.getByRole("button", { name: "Rebuild" }).click();
  await expect(card.getByText("Out of date")).toHaveCount(0);
  await page.reload();
  await card.getByRole("button", { name: "Preview" }).click();
  const dialog = page.getByRole("dialog", { name: "Systems CV" });
  await expect(dialog.getByTitle("Systems CV")).toBeVisible();
  const file = await (await request.get(`/api/profile/cvs/${cv.id}?content=1`)).json();
  const { text } = await extractText(new Uint8Array(Buffer.from(file.base64, "base64")), { mergePages: true });
  expect(text).toContain("Rebuilt a storage engine.");
  expect(text).not.toContain("Previous revision.");
  expect((await (await request.get("/api/profile/cvs")).json()).cvs.map(entry => entry.id)).toEqual([cv.id]);
});

test("uploaded CVs can change favourites and default, and deletion requires confirmation", async ({ page, request }) => {
  await page.goto("/#/cvs/favourites");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: /Drop a CV here/ }).click(),
  ]);
  await chooser.setFiles(["Primary", "Alternate"].map(name => ({
    name: name + ".txt", mimeType: "text/plain", buffer: Buffer.from(name + " résumé"),
  })));
  const favourites = page.getByRole("region", { name: "Favourites", exact: true });
  const others = page.getByRole("region", { name: "Other CVs" });
  const primary = favourites.getByRole("listitem").filter({ hasText: "Primary" });
  await expect(primary.getByRole("button", { name: "Default CV" })).toBeVisible();
  await expect(primary.getByRole("button", { name: /always a favourite/ })).toBeDisabled();
  const { resume } = await (await request.get("/api/profile/resume")).json();
  const invalid = await request.patch(`/api/profile/cvs/${resume.id}`, { data: {
    favourite: false, name: "Primary.txt", base64: Buffer.from("Replacement").toString("base64"),
  } });
  expect(invalid.status()).toBe(400);
  const protectedFile = await (await request.get("/api/profile/resume?content=1")).json();
  expect(Buffer.from(protectedFile.base64, "base64").toString()).toBe("Primary résumé");
  await favourites.getByRole("button", { name: "Remove Alternate from favourites" }).click();
  await expect(others.getByRole("button", { name: "Add Alternate to favourites" })).toBeVisible();
  await page.reload();
  await others.getByRole("button", { name: "Make Alternate the default" }).click();
  const alternate = favourites.getByRole("listitem").filter({ hasText: "Alternate" });
  await expect(alternate.getByRole("button", { name: "Default CV" })).toBeVisible();
  const remove = alternate.getByRole("button", { name: "Delete Alternate" });
  const dialog = page.getByRole("dialog", { name: "Delete this CV?" });
  await remove.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(alternate).toBeVisible();
  await remove.click();
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(alternate).toHaveCount(0);
  await page.reload();
  await expect(favourites.getByRole("listitem")).toHaveCount(1);
  await expect(primary.getByRole("button", { name: "Default CV" })).toBeVisible();
});
