/**
 * HTTP-level checks for UI context routes against a temporary bridge listen.
 */
import assert from "node:assert/strict";
import { describe, it, before, after } from "node:test";
import http from "node:http";
import {
  completeCommand,
  enqueueCommand,
  getUiContext,
  putUiContext,
  resetUiContextForTests,
  subscribeCommands,
  waitForCommandResult,
} from "../ui-context.mjs";

describe("ui-context HTTP semantics", () => {
  before(() => resetUiContextForTests());
  after(() => resetUiContextForTests());

  it("round-trips context put/get shape used by the UI and MCP", () => {
    resetUiContextForTests();
    putUiContext({
      route: { section: "discover", sub: "scans" },
      hash: "#/discover",
      apply: {
        active: true,
        jobId: 42,
        currentFieldIndex: 1,
        fields: [{ index: 1, label: "Email", kind: "email", filled: false }],
      },
    });
    const ctx = getUiContext();
    assert.equal(ctx.uiConnected, true);
    assert.equal(ctx.apply.jobId, 42);
    assert.equal(ctx.apply.currentFieldIndex, 1);
  });

  it("times out commands when UI is connected but never completes", async () => {
    resetUiContextForTests();
    putUiContext({ route: { section: "home" }, hash: "#/home" });
    // Pretend UI is listening so we don't fail-fast.
    const unsub = subscribeCommands(() => {});
    const cmd = enqueueCommand({ name: "navigate", arguments: { section: "pipeline" } });
    const result = await waitForCommandResult(cmd.id, 50);
    assert.equal(result.ok, false);
    assert.match(String(result.error), /Timed out/i);
    unsub();
  });

  it("can complete a command after enqueue", async () => {
    resetUiContextForTests();
    putUiContext({ route: { section: "home" }, hash: "#/home" });
    const unsub = subscribeCommands(() => {});
    const cmd = enqueueCommand({ name: "apply_get_fields", arguments: {} });
    const waiting = waitForCommandResult(cmd.id, 2_000);
    completeCommand(cmd.id, { ok: true, result: { fields: [] } });
    const result = await waiting;
    assert.equal(result.ok, true);
    assert.deepEqual(result.result, { fields: [] });
    unsub();
  });
});

describe("ui-context tiny HTTP server", () => {
  /** @type {http.Server | null} */
  let server = null;
  let port = 0;

  before(async () => {
    resetUiContextForTests();
    const { getUiContext, putUiContext, enqueueCommand, waitForCommandResult, allowedCommandNames } =
      await import("../ui-context.mjs");
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.method === "GET" && url.pathname === "/api/ui/context") {
        send(200, { context: getUiContext(), commands: allowedCommandNames() });
        return;
      }
      if (req.method === "PUT" && url.pathname === "/api/ui/context") {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        send(200, { context: putUiContext(body) });
        return;
      }
      if (req.method === "POST" && url.pathname === "/api/ui/command") {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        try {
          const cmd = enqueueCommand({ name: body.name, arguments: body.arguments });
          const result = await waitForCommandResult(cmd.id, body.waitMs ?? 100);
          send(200, result);
        } catch (err) {
          send(err.status || 400, { error: err.message });
        }
        return;
      }
      send(404, { error: "not found" });
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => {
        port = server.address().port;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) await new Promise((r) => server.close(r));
    resetUiContextForTests();
  });

  it("GET/PUT /api/ui/context over HTTP", async () => {
    const put = await fetch(`http://127.0.0.1:${port}/api/ui/context`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        route: { section: "settings", part: "ai" },
        hash: "#/settings/ai",
        apply: { active: false },
      }),
    });
    assert.equal(put.status, 200);
    const putBody = await put.json();
    assert.equal(putBody.context.hash, "#/settings/ai");

    const get = await fetch(`http://127.0.0.1:${port}/api/ui/context`);
    const getBody = await get.json();
    assert.equal(getBody.context.route.part, "ai");
    assert.ok(Array.isArray(getBody.commands));
    assert.ok(getBody.commands.includes("navigate"));
  });
});
