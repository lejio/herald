#!/usr/bin/env node
/**
 * Smoke-test: register tools and (optionally) hit a live bridge.
 * Usage: node mcp/smoke-test.mjs [--live]
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerAllTools } from "./tools/index.mjs";
import { registerResources } from "./resources.mjs";
import { bridgeFetch, bridgeBase } from "./client.mjs";

const live = process.argv.includes("--live");

const server = new McpServer(
  { name: "project-x", version: "0.1.0" },
  { capabilities: { tools: {}, resources: {} } },
);
registerAllTools(server);
registerResources(server);

const tools = Object.keys(server._registeredTools || {});
const resources = Object.keys(server._registeredResources || {});
console.log(`Registered ${tools.length} tools, ${resources.length} resources`);
if (tools.length < 80) {
  console.error("Expected at least 80 tools");
  process.exit(1);
}

if (live) {
  console.log(`Probing bridge at ${bridgeBase()}…`);
  const health = await bridgeFetch("/api/health");
  console.log("health.ok =", health.ok);
  const ctx = await bridgeFetch("/api/ui/context");
  console.log("ui.connected =", ctx.context?.uiConnected, "hash =", ctx.context?.hash || "(none)");
  // Round-trip context put (as the UI would).
  const put = await bridgeFetch("/api/ui/context", {
    method: "PUT",
    body: {
      route: { section: "pipeline", status: "inbox" },
      hash: "#/pipeline/inbox",
      apply: { active: false },
    },
  });
  console.log("put uiConnected =", put.context?.uiConnected);
}

console.log("ok");
