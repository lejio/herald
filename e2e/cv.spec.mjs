import { readFile } from "node:fs/promises";
import { extractText, getDocumentProxy } from "unpdf";
import { test, expect } from "./support/fixtures.mjs";

const profile = {
  firstName: "Casey", lastName: "Sample", email: "casey@example.test",
  bio: "Builds compiler tools.",
  background: { currentTitle: "Compiler Engineer", currentCompany: "Example Company", skills: ["Rust"] },
};

async function downloadPdf(page, filename) {
  const button = page.getByRole("button", { name: "Download PDF" });
  await expect(button).toBeEnabled();
  // The dock floats above the bottom of the viewport. Scroll the control into clear view.
  await button.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(download.suggestedFilename()).toBe(filename);
  expect(await download.failure()).toBeNull();
  const bytes = await readFile(await download.path());
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
  const doc = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const { width, height } = (await doc.getPage(1)).getViewport({ scale: 1 });
    const { text } = await extractText(doc, { mergePages: true });
    return { text, width, height, pages: doc.numPages, bytes };
  } finally {
    await doc.loadingTask.destroy();
  }
}

test("an empty studio leads to the master editor and downloads the saved edits", async ({ page }) => {
  await page.goto("/#/cvs/studio");
  await expect(page.getByRole("button", { name: "Download PDF" })).toHaveCount(0);
  await page.getByRole("button", { name: "Go to the master CV" }).click();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Summary", { exact: true }).fill("Designed the checksum service.");
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  const pdf = await downloadPdf(page, "Master-CV.pdf");
  expect(pdf.pages).toBe(1);
  expect(pdf.text).toContain("Designed the checksum service.");
});

test("studio controls change the downloaded PDF, the saved copy, and the text read by MCP", async ({ page, request, mcp }) => {
  await expect(await request.put("/api/profile", { data: profile })).toBeOK();
  await page.goto("/#/cvs");
  await page.getByRole("tab", { name: "Studio", exact: true }).click();
  await page.getByLabel("Name this CV").fill("Compiler roles");

  const original = await downloadPdf(page, "Compiler-roles.pdf");
  expect(original.text).toContain("Example Company");
  expect(original.text).toContain("Builds compiler tools.");

  await page.getByRole("tab", { name: "Custom", exact: true }).click();
  await page.getByLabel("Custom summary").fill("Specialist in static analysis.");
  await page.getByRole("tab", { name: "A4", exact: true }).click();
  await page.getByRole("checkbox", { name: /Compiler Engineer at Example Company/ }).click();
  await page.getByRole("checkbox", { name: "Make it my default CV" }).click();
  const preview = page.getByTitle("CV preview", { exact: true });
  await expect(preview).toBeVisible();
  const beforeSave = await preview.getAttribute("src");
  await page.getByRole("button", { name: "Save to my CVs" }).click();
  await expect(page.getByRole("button", { name: "Update this CV" })).toBeVisible();
  await expect(preview).not.toHaveAttribute("src", beforeSave);
  const pdf = await downloadPdf(page, "Compiler-roles.pdf");
  expect(pdf.pages).toBe(1);
  expect(Math.abs(pdf.width - 595)).toBeLessThan(2);
  expect(Math.abs(pdf.height - 842)).toBeLessThan(2);
  expect(pdf.text).toContain("Casey Sample");
  expect(pdf.text).toContain("Specialist in static analysis.");
  expect(pdf.text).toContain("Rust");
  expect(pdf.text).not.toMatch(/Example Company|Builds compiler tools/);
  const saved = await (await request.get("/api/profile/resume?content=1")).json();
  expect(Buffer.from(saved.base64, "base64").equals(pdf.bytes)).toBe(true);
  expect((await mcp.call("get_cv_text")).text).toContain("Specialist in static analysis.");

  await page.getByRole("tab", { name: /Favourites/ }).click();
  await page.reload();
  const card = page.getByRole("listitem").filter({ hasText: "Compiler roles" });
  await expect(card.getByRole("button", { name: "Default CV" })).toBeVisible();
  await card.getByRole("button", { name: "Edit in studio" }).click();
  await expect(page.getByLabel("Custom summary")).toHaveValue("Specialist in static analysis.");
  await expect(page.getByRole("checkbox", { name: /Compiler Engineer at Example Company/ })).not.toBeChecked();
  await page.getByLabel("Custom summary").fill("Improved compiler diagnostics.");
  await page.getByRole("button", { name: "Update this CV" }).click();
  await expect(page.getByText("CV updated", { exact: true })).toBeVisible();
  const replacement = await downloadPdf(page, "Compiler-roles.pdf");
  expect(replacement.text).toContain("Improved compiler diagnostics.");
  expect(replacement.text).not.toContain("Specialist in static analysis.");
  const { cvs } = await mcp.call("list_cvs");
  expect(cvs.map(cv => cv.id)).toEqual([saved.id]);
  const revised = await mcp.call("get_cv_text", { cvId: saved.id });
  expect(revised.text).toContain("Improved compiler diagnostics.");
  expect(revised.text).not.toContain("Specialist in static analysis.");
});

test("a source change between preview and save requires reviewing a fresh PDF", async ({ page, request }) => {
  await expect(await request.put("/api/profile", { data: profile })).toBeOK();
  await page.goto("/#/cvs/studio");
  await page.getByLabel("Name this CV").fill("Review copy");
  const save = page.getByRole("button", { name: "Save to my CVs" });
  await expect(save).toBeEnabled();

  // Another client updates the source while this browser still holds the older preview.
  await expect(await request.put("/api/cv/master", { data: { summary: "Revised after preview." } })).toBeOK();
  const rejected = page.waitForResponse(r => r.url().endsWith("/api/cv/save") && r.request().method() === "POST");
  await save.click();
  expect((await rejected).status()).toBe(409);
  const warning = page.getByText(/master CV or profile changed since this preview/i);
  await expect(warning).toBeVisible();
  expect((await (await request.get("/api/profile/cvs")).json()).cvs).toHaveLength(0);
  // Moving off the notification lets it dismiss before the next click.
  await page.getByLabel("Name this CV").hover();
  await expect(warning).toBeHidden();
  await expect(save).toBeEnabled();
  expect((await downloadPdf(page, "Review-copy.pdf")).text).toContain("Revised after preview.");
  await save.click();
  await expect(page.getByRole("button", { name: "Update this CV" })).toBeVisible();
});

test("Save as new applies the selected default and preserves the original PDF", async ({ page, request }) => {
  await expect(await request.put("/api/profile", { data: profile })).toBeOK();
  const create = await request.post("/api/cv/save", { data: { label: "Original" } });
  await expect(create).toBeOK();
  const { cv } = await create.json();
  const fileUrl = `/api/profile/cvs/${cv.id}?content=1`;
  const original = await (await request.get(fileUrl)).json();
  await page.goto("/#/cvs/favourites");
  await page.getByRole("button", { name: "Edit in studio" }).click();
  await page.getByLabel("Name this CV").fill("Analysis");
  await page.getByRole("tab", { name: "Custom", exact: true }).click();
  await page.getByLabel("Custom summary").fill("Built a new analysis engine.");
  const options = page.getByRole("group", { name: "When saving as new" });
  await options.getByRole("checkbox", { name: "Make it my default CV" }).click();
  await page.getByRole("button", { name: "Save as new" }).click();
  await expect(page.getByText("Saved to your CVs", { exact: true })).toBeVisible();
  const pdf = await downloadPdf(page, "Analysis.pdf");
  expect(pdf.text).toContain("Built a new analysis engine.");
  await page.getByRole("tab", { name: /Favourites/ }).click();
  await page.reload();
  const cards = page.getByRole("region", { name: "Favourites" }).getByRole("listitem");
  await expect(cards).toHaveCount(2);
  await expect(cards.filter({ hasText: "Analysis" }).getByRole("button", { name: "Default CV" })).toBeVisible();
  await expect(cards.filter({ hasText: "Original" }).getByRole("button", { name: "Make Original the default" })).toBeVisible();
  expect((await (await request.get(fileUrl)).json()).base64).toBe(original.base64);
});

test("the page limit trims bullets from the download and removing it restores them", async ({ page, request }) => {
  const experience = Array.from({ length: 4 }, (_, team) => ({
    company: `Compiler team ${team + 1}`, role: "Engineer",
    bullets: Array.from({ length: 8 }, (_, project) =>
      `Project T${team}P${project} reduced build times across the toolchain. Documented the migration, measured its impact and supported developers during the rollout.`),
  }));
  await expect(await request.put("/api/cv/master", { data: { experience } })).toBeOK();
  await page.goto("/#/cvs/studio");
  await page.getByLabel("Name this CV").fill("Project history");
  const report = page.getByTestId("fit-report");
  await report.getByRole("button", { name: "See what" }).click();
  const cut = await report.getByRole("listitem").allTextContents();
  expect(cut.length).toBeGreaterThan(0);
  const omitted = cut.map(label => label.match(/T\d+P\d+/)[0]);
  const compact = await downloadPdf(page, "Project-history.pdf");
  expect(compact.pages).toBe(1);
  for (const marker of omitted) expect(compact.text).not.toContain(marker);

  await page.getByRole("tab", { name: "No limit" }).click();
  const full = await downloadPdf(page, "Project-history.pdf");
  expect(full.pages).toBeGreaterThan(1);
  await expect(report).toContainText(`${full.pages} pages`);
  for (const entry of experience) {
    for (const bullet of entry.bullets) expect(full.text).toContain(bullet.split(" ")[1]);
  }
});
