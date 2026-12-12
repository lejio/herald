import { z } from "zod";
import { tool } from "../util.mjs";

/**
 * @param {import('@modelcontextprotocol/sdk/server/mcp.js').McpServer} server
 * @param {() => Array<Record<string, unknown>>} getCatalog
 */
export function registerHelpTools(server, getCatalog) {
  server.registerTool(
    "tool_help",
    {
      title: "Tool documentation",
      description:
        "Full Project X MCP docs: types, enums, required params, and what each tool returns. " +
        "Call with name for one tool, query to search, or neither for a short index of all tools. " +
        "Use this when the client only shows bare signatures like list_jobs(status, query, limit).",
      inputSchema: {
        name: z
          .string()
          .optional()
          .describe("Exact tool name, e.g. list_jobs or start_scan"),
        query: z
          .string()
          .optional()
          .describe("Substring to search in tool names/descriptions"),
      },
    },
    tool(async ({ name, query }) => {
      const catalog = getCatalog();
      if (name) {
        const hit = catalog.find((t) => t.name === name);
        if (!hit) {
          const close = catalog
            .filter((t) => t.name.includes(String(name).toLowerCase()))
            .map((t) => t.name)
            .slice(0, 12);
          return {
            error: `Unknown tool "${name}".`,
            suggestions: close,
            hint: "Omit name for the full index, or pass query to search.",
          };
        }
        return hit;
      }
      if (query) {
        const q = String(query).toLowerCase();
        const hits = catalog.filter(
          (t) =>
            t.name.includes(q) ||
            String(t.title).toLowerCase().includes(q) ||
            String(t.description).toLowerCase().includes(q),
        );
        return {
          query,
          count: hits.length,
          tools: hits.map((t) => ({
            name: t.name,
            title: t.title,
            description: t.description,
            parameters: t.parameters,
            required: t.required,
          })),
        };
      }
      return {
        count: catalog.length,
        note: "Call tool_help with name=\"list_jobs\" (etc.) for full parameter types and enums. Important: job status is skip not skipped; destructive tools need confirm:true.",
        tools: catalog.map((t) => ({
          name: t.name,
          title: t.title,
          summary: String(t.description).split("\n")[0],
          params: Object.keys(t.parameters || {}),
          required: t.required,
        })),
      };
    }),
  );
}
