export const listing = {
  public_slug: "compiler-engineer", title: "Compiler Engineer", company: "Example Tools",
  location: "Remote, US", apply_url: "https://jobs.example.test/roles/compiler",
};

export async function startCatalogueScan(page, query) {
  await page.getByRole("button", { name: /^Scan now/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Scan type").selectOption("freehire");
  await dialog.getByLabel("Query", { exact: true }).fill(query);
  await dialog.getByLabel("Countries").fill("US");
  await dialog.getByLabel("Result limit").press("Home");
  await dialog.getByRole("button", { name: /^Start scan/ }).click();
}
