import { test, expect } from "./support/fixtures.mjs";
import { listing } from "./support/catalogue.mjs";

test("the stdio client sees browser clicks and navigates the same page back", async ({ page, mcp }) => {
  const { tools } = await mcp.client.listTools();
  const scan = tools.find(tool => tool.name === "start_scan");
  expect(scan.inputSchema.properties.scanType.enum).toContain("freehire");
  expect((await mcp.call("tool_help", { name: "start_scan" })).parameters.q.type).toBe("string");
  const { resources } = await mcp.client.listResources();
  expect(resources.map(r => r.uri)).toContain("herald://context");

  const context = async () => {
    const result = await mcp.client.readResource({ uri: "herald://context" });
    return JSON.parse(result.contents[0].text).context;
  };
  expect((await context()).uiConnected).toBe(false);
  await page.goto("/#/discover");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "freehire", exact: true }).click();
  await expect.poll(context).toMatchObject({ uiConnected: true, hash: "#/settings/freehire" });
  const result = await mcp.call("navigate", { section: "cvs", part: "studio" });
  expect(result.ok).toBe(true);
  await expect(page).toHaveURL(/#\/cvs\/studio$/);
  await expect(page.getByRole("button", { name: "Go to the master CV" })).toBeVisible();
  await expect.poll(context).toMatchObject({ hash: "#/cvs/studio" });
});

test("a streamed MCP dry-run leaves the inbox empty until the user adds the result", async ({ page, mcp, provider }) => {
  provider.on("GET", "/jobs/search", ({ query }) => {
    expect(query).toMatchObject({ q: "compiler", countries: "US", limit: "1" });
    return { data: [listing], meta: { total: 1 } };
  });
  const run = await mcp.call("start_scan", { scanType: "freehire", dryRun: true, q: "compiler", countries: "US", limit: 1 });
  expect(run).toMatchObject({ offerCount: 1, done: { receipt: { dryRun: true, added: 0 }, offers: [{ inInbox: false }] } });
  expect((await mcp.call("count_jobs", { status: "inbox" })).count).toBe(0);

  await page.goto("/#/discover/run/active");
  await expect(page.getByRole("link", { name: /Compiler Engineer/ })).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await mcp.call("count_jobs", { status: "inbox" })).count).toBe(1);
  await page.getByRole("button", { name: "Open inbox", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Inbox 1" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("checkbox", { name: "Select Compiler Engineer" })).toBeVisible();
  expect((await mcp.call("list_jobs", { status: "inbox" })).jobs).toMatchObject([{ company: "Example Tools", role: "Compiler Engineer" }]);
});
