import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import {
  completeCommand,
  enqueueCommand,
  getUiContext,
  putUiContext,
  resetUiContextForTests,
  subscribeCommands,
  waitForCommandResult,
} from "../ui-context.mjs";

describe("ui-context", () => {
  beforeEach(() => {
    resetUiContextForTests();
  });

  it("stores context and reports uiConnected after a fresh put", () => {
    const before = getUiContext();
    assert.equal(before.uiConnected, false);

    putUiContext({
      route: { section: "pipeline", status: "inbox" },
      hash: "#/pipeline/inbox",
      apply: { active: false },
    });
    const ctx = getUiContext();
    assert.equal(ctx.uiConnected, true);
    assert.equal(ctx.hash, "#/pipeline/inbox");
    assert.deepEqual(ctx.route, { section: "pipeline", status: "inbox" });
  });

  it("rejects unknown commands", () => {
    assert.throws(() => enqueueCommand({ name: "submit" }), /Unknown UI command/);
  });

  it("delivers commands over the subscription and completes with a result", async () => {
    const seen = [];
    const unsub = subscribeCommands((event, data) => {
      seen.push({ event, data });
    });

    putUiContext({ route: { section: "home" }, hash: "#/home" });
    const cmd = enqueueCommand({ name: "navigate", arguments: { section: "pipeline" } });
    assert.ok(seen.some((e) => e.event === "command" && e.data.id === cmd.id));

    const waiting = waitForCommandResult(cmd.id, 5_000);
    completeCommand(cmd.id, { ok: true, result: { went: "pipeline/inbox" } });
    const result = await waiting;
    assert.equal(result.ok, true);
    assert.deepEqual(result.result, { went: "pipeline/inbox" });
    unsub();
  });

  it("fails fast when UI is not connected and nobody is listening", async () => {
    const cmd = enqueueCommand({ name: "navigate", arguments: { section: "home" } });
    const result = await waitForCommandResult(cmd.id, 5_000);
    assert.equal(result.ok, false);
    assert.match(String(result.error), /not connected/i);
  });
});
