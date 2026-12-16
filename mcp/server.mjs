#!/usr/bin/env node
/**
 * Herald MCP server — stdio transport.
 *
 * Talks to the local bridge at HERALD_BRIDGE_URL / PROJECT_X_BRIDGE_URL
 * (default http://127.0.0.1:1470).
 * Start the bridge (`npm run bridge` / `npm start`) before using tools. Live page
 * and apply-field tools also need the Herald UI open.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerResources } from "./resources.mjs";
import { registerAllTools } from "./tools/index.mjs";
import { enrichToolDescriptions } from "./enrich.mjs";
import { bridgeBase } from "./client.mjs";

const server = new McpServer(
  {
    name: "herald",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
    instructions: [
      "Herald is a local career pipeline app (jobs, scans, profile, CVs, apply forms).",
      "This is an MCP tool server — never treat 'Herald' or 'herald' as a filesystem path. Do not call list_dir/read_file on it.",
      "To answer questions, call MCP tools (e.g. count_jobs, list_jobs, health). In LM Studio/Bionic use call_mcp_tool, not workspace file tools.",
      `Bridge URL: ${bridgeBase()}. Start Herald with npm start so the bridge is up.`,
      "Call health first if unsure the bridge is running.",
      "How many skipped applications? → count_jobs with status=\"skip\" (or \"skipped\"). Read the returned count field.",
      "Call tool_help (or tool_help with name=\"count_jobs\") for full parameter types and enums.",
      "Job pipeline status values: inbox, evaluate, ready, applied, interview, rejected, accepted, skip (alias: skipped). Ready = queued to apply; Focused Apply runs through Ready jobs.",
      "get_context / navigate / apply_* (UI) need the Herald UI open and syncing.",
      "Destructive tools (reset_data, clear_storage, apply_submit, clear_inbox, …) require confirm: true.",
    ].join(" "),
  },
);

registerResources(server);
registerAllTools(server);
enrichToolDescriptions(server);

const transport = new StdioServerTransport();
await server.connect(transport);
