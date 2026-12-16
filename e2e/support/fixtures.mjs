import { test as base, expect, chromium } from "@playwright/test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { preview } from "vite";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const origin = (server) => `http://127.0.0.1:${server.address().port}`;

// The tests supply responses only at the external provider boundary.
// Unexpected requests fail the test even if the app catches the provider error.
export const test = base.extend({
  liveCatalogue: [false, { option: true }],

  provider: async ({}, use) => {
    const routes = new Map();
    const requests = [];
    const errors = [];
    const server = createServer(async (req, res) => {
      const url = new URL(req.url, origin(server));
      const key = req.method + " " + url.pathname;
      try {
        const route = routes.get(key);
        if (!route) throw new Error("Unexpected Freehire request: " + key);
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const request = {
          key, query: Object.fromEntries(url.searchParams), headers: req.headers,
          body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined,
        };
        requests.push(request);
        const { status = 200, ...body } = await route(request);
        res.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));
      } catch (err) {
        errors.push(String(err));
        res.writeHead(500).end(JSON.stringify({ error: String(err) }));
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      await use({
        url: origin(server), requests,
        on(method, path, handler) { routes.set(`${method} /api/v1${path}`, handler); },
      });
      expect(errors).toEqual([]);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  },

  app: async ({ provider, liveCatalogue }, use, testInfo) => {
    const root = await mkdtemp(join(tmpdir(), "herald-playwright-"));
    const bridge = spawn(process.execPath, ["--import", "./e2e/support/provider-fetch.mjs", "bridge/server.mjs"], {
      cwd: repo,
      env: {
        PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: tmpdir(),
        HERALD_DATA: root, CAREER_OPS_ROOT: root, HERALD_DB: join(root, "herald.sqlite"),
        HERALD_BRIDGE_PORT: "0", HERALD_BROWSER_BIN: chromium.executablePath(),
        E2E_PROVIDER_URL: liveCatalogue ? "" : provider.url,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const closed = once(bridge, "close");
    let stderr = "";
    bridge.stderr.on("data", (chunk) => { stderr += chunk; });
    let frontend;
    try {
      let bridgeURL;
      const lines = createInterface({ input: bridge.stdout, signal: AbortSignal.timeout(15_000) });
      for await (const line of lines) {
        const match = /^Herald bridge on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line);
        if (match) { bridgeURL = match[1]; break; }
      }
      if (!bridgeURL) throw new Error("Test bridge did not start. " + stderr);

      const health = await (await fetch(bridgeURL + "/api/health")).json();
      expect(health.dataRoot).toBe(root);
      const setup = await fetch(bridgeURL + "/api/onboarding/complete", { method: "POST" });
      expect(setup.ok).toBe(true);

      frontend = await preview({
        root: repo, configFile: false, logLevel: "error",
        preview: { host: "127.0.0.1", port: 0, proxy: { "/api": bridgeURL } },
      });
      await use({ url: origin(frontend.httpServer), bridgeURL });
    } finally {
      // Closing the bridge also ends the open SSE streams on the proxy.
      bridge.kill("SIGTERM");
      await closed;
      if (frontend) await frontend.close();
      if (stderr && testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach("bridge.stderr", { body: stderr, contentType: "text/plain" });
      }
      await rm(root, { recursive: true, force: true });
    }
  },

  baseURL: async ({ app }, use) => { await use(app.url); },

  mcp: async ({ app }, use) => {
    const client = new Client({ name: "herald-playwright", version: "1" });
    const transport = new StdioClientTransport({
      command: process.execPath, args: [join(repo, "mcp/server.mjs")],
      env: { HERALD_BRIDGE_URL: app.bridgeURL },
    });
    try {
      await client.connect(transport);
      await use({
        client,
        async call(name, args = {}) {
          const result = await client.callTool({ name, arguments: args });
          expect(result.isError, result.content[0]?.text).toBeFalsy();
          return JSON.parse(result.content[0].text);
        },
      });
    } finally {
      await client.close();
    }
  },
});

export { expect };
