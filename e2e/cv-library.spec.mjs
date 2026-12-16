import { extractText } from "unpdf";
import { test, expect } from "./support/fixtures.mjs";

test("saving the master or CV header details automatically updates saved Studio PDFs", async ({ page, request }) => {
  const pdfText = async (id) => {
    const file = await (await request.get(`/api/profile/cvs/${id}?content=1`)).json();
    const bytes = new Uint8Array(Buffer.from(file.base64, "base64"));
    return (await extractText(bytes, { mergePages: true })).text;
  };

  await expect(await request.put("/api/profile", { data: { firstName: "Ada", email: "old@example.test" } })).toBeOK();
  await expect(await request.put("/api/cv/master", { data: {
    summary: "Previous revision.",
    experience: [{ id: "private-role", role: "Private role" }, { id: "systems", role: "Engineer" }],
  } })).toBeOK();
  const recipe = { paper: "a4", hidden: ["private-role"], maxPages: 2 };
  const save = await request.post("/api/cv/save", { data: { label: "Systems CV", recipe } });
  await expect(save).toBeOK();
  const { cv } = await save.json();
  await expect(await request.patch(`/api/profile/cvs/${cv.id}`, { data: { tags: ["systems"] } })).toBeOK();
  const upload = await request.post("/api/profile/cvs", { data: {
    name: "Original.txt", base64: Buffer.from("An uploaded copy").toString("base64"),
  } });
  await expect(upload).toBeOK();
  const { cv: uploaded } = await upload.json();
  const variant = await request.post("/api/cv/save", { data: {
    label: "Alternate", favourite: false, recipe: { summaryMode: "custom", summaryText: "Custom summary." },
  } });
  await expect(variant).toBeOK();
  const { cv: alternate } = await variant.json();

  await page.goto("/#/cvs/master");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Summary", { exact: true }).fill("Rebuilt a storage engine.");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: /Favourites/ }).click();
  const card = page.getByRole("listitem").filter({ hasText: "Systems CV" });
  await expect(card.getByRole("button", { name: "Default CV" })).toBeVisible();
  await expect(card.getByText("Out of date")).toHaveCount(0);
  expect(await pdfText(cv.id)).toContain("Rebuilt a storage engine.");
  expect(await pdfText(cv.id)).not.toMatch(/Previous revision|Private role/);
  expect(await pdfText(alternate.id)).toContain("Custom summary.");

  await expect(await request.put("/api/profile", { data: { email: "new@example.test" } })).toBeOK();
  const refreshed = await pdfText(cv.id);
  expect(refreshed).toContain("new@example.test");
  expect(refreshed).not.toContain("old@example.test");
  expect(await pdfText(alternate.id)).toContain("new@example.test");
  const { cvs } = await (await request.get("/api/profile/cvs")).json();
  expect(cvs.find(entry => entry.id === cv.id)).toMatchObject({
    label: "Systems CV", isDefault: true, favourite: true, tags: ["systems"], origin: { recipe },
  });
  expect(cvs.find(entry => entry.id === alternate.id).favourite).toBe(false);
  const savedUpload = await (await request.get(`/api/profile/cvs/${uploaded.id}?content=1`)).json();
  expect(Buffer.from(savedUpload.base64, "base64").toString()).toBe("An uploaded copy");
});

test("a recipe that cannot rebuild keeps its previous PDF and recovers on the next edit", async ({ request }) => {
  const source = { summary: "Visible summary.", experience: [{ id: "hidden-role", role: "Hidden role" }] };
  await expect(await request.put("/api/cv/master", { data: source })).toBeOK();
  const save = await request.post("/api/cv/save", { data: { recipe: { hidden: ["hidden-role"] } } });
  await expect(save).toBeOK();
  const { cv } = await save.json();
  const read = async () => (await request.get(`/api/profile/cvs/${cv.id}?content=1`)).json();
  const previous = await read();

  const hidden = await request.put("/api/cv/master", { data: { ...source, summary: "" } });
  await expect(hidden).toBeOK();
  expect((await hidden.json()).staleIds).toEqual([cv.id]);
  expect((await read()).base64).toBe(previous.base64);

  const restored = await request.put("/api/cv/master", { data: { ...source, summary: "A new summary." } });
  await expect(restored).toBeOK();
  expect((await restored.json()).staleIds).toEqual([]);
  expect((await read()).base64).not.toBe(previous.base64);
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
