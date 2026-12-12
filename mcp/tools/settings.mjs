import { z } from "zod";
import { bridgeFetch } from "../client.mjs";
import { requireConfirm, tool } from "../util.mjs";

export function registerSettingsTools(server) {
  server.registerTool(
    "list_memories",
    {
      title: "List assistant memories",
      description: "List memories the in-app assistant has saved about the user.",
      inputSchema: {
        q: z.string().optional(),
        kind: z.string().optional(),
      },
    },
    tool(async (args) => bridgeFetch("/api/assistant/memory", { query: args })),
  );

  server.registerTool(
    "save_memory",
    {
      title: "Save memory",
      description: "Create an assistant memory entry.",
      inputSchema: {
        kind: z.string(),
        key: z.string(),
        value: z.string(),
        source: z.string().optional(),
        jobId: z.number().int().optional(),
      },
    },
    tool(async (body) =>
      bridgeFetch("/api/assistant/memory", { method: "POST", body }),
    ),
  );

  server.registerTool(
    "update_memory",
    {
      title: "Update memory",
      description: "Patch an assistant memory by id.",
      inputSchema: {
        id: z.union([z.string(), z.number()]),
        kind: z.string().optional(),
        key: z.string().optional(),
        value: z.string().optional(),
        source: z.string().optional(),
      },
    },
    tool(async ({ id, ...body }) =>
      bridgeFetch(`/api/assistant/memory/${encodeURIComponent(String(id))}`, {
        method: "PATCH",
        body,
      }),
    ),
  );

  server.registerTool(
    "delete_memory",
    {
      title: "Delete memory",
      description: "Delete one assistant memory by id.",
      inputSchema: { id: z.union([z.string(), z.number()]) },
    },
    tool(async ({ id }) =>
      bridgeFetch(`/api/assistant/memory/${encodeURIComponent(String(id))}`, {
        method: "DELETE",
      }),
    ),
  );

  server.registerTool(
    "clear_memories",
    {
      title: "Clear all memories",
      description: "Delete all assistant memories. Requires confirm: true.",
      inputSchema: { confirm: z.boolean() },
    },
    tool(async ({ confirm }) => {
      requireConfirm({ confirm }, "clear all memories");
      return bridgeFetch("/api/assistant/memory", { method: "DELETE" });
    }),
  );

  server.registerTool(
    "get_assistant_thread",
    {
      title: "Get assistant thread",
      description: "Load the saved in-app assistant conversation.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/assistant/thread")),
  );

  server.registerTool(
    "clear_assistant_thread",
    {
      title: "Clear assistant thread",
      description: "Clear the saved assistant conversation. Requires confirm: true.",
      inputSchema: { confirm: z.boolean() },
    },
    tool(async ({ confirm }) => {
      requireConfirm({ confirm }, "clear the assistant thread");
      return bridgeFetch("/api/assistant/thread", { method: "DELETE" });
    }),
  );

  server.registerTool(
    "get_ai_settings",
    {
      title: "Get AI settings",
      description: "Read AI provider settings (API key is masked).",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/ai/settings")),
  );

  server.registerTool(
    "set_ai_settings",
    {
      title: "Set AI settings",
      description: "Update AI provider/model/key/baseUrl. Key is never echoed back in full.",
      inputSchema: {
        provider: z.string().optional(),
        apiKey: z.string().optional(),
        baseUrl: z.string().optional(),
        model: z.string().optional(),
      },
    },
    tool(async (body) => {
      const res = await bridgeFetch("/api/ai/settings", { method: "PUT", body });
      return {
        ...res,
        apiKey: res.apiKey ? "••••••••" : "",
        hasKey: Boolean(res.hasKey ?? res.apiKey),
      };
    }),
  );

  server.registerTool(
    "get_storage",
    {
      title: "Get storage usage",
      description: "Storage breakdown under the data directory.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/storage")),
  );

  server.registerTool(
    "clear_storage",
    {
      title: "Clear storage target",
      description:
        "Clear a storage bucket: jobDetails | scanHistory | activity | assistant | applyBrowser. Requires confirm: true.",
      inputSchema: {
        target: z.enum([
          "jobDetails",
          "scanHistory",
          "activity",
          "assistant",
          "applyBrowser",
        ]),
        confirm: z.boolean(),
      },
    },
    tool(async ({ target, confirm }) => {
      requireConfirm({ confirm }, `clear storage target "${target}"`);
      return bridgeFetch("/api/storage/clear", { method: "POST", body: { target } });
    }),
  );

  server.registerTool(
    "export_data",
    {
      title: "Export data snapshot",
      description: "Write an export snapshot under the data directory.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/export", { method: "POST", body: {} })),
  );

  server.registerTool(
    "reset_data",
    {
      title: "Reset data",
      description:
        "Reset preferences | jobs | profile | everything. DESTRUCTIVE. Requires confirm: true.",
      inputSchema: {
        scope: z.enum(["preferences", "jobs", "profile", "everything"]),
        confirm: z.boolean(),
      },
    },
    tool(async ({ scope, confirm }) => {
      requireConfirm({ confirm }, `reset data scope "${scope}"`);
      return bridgeFetch("/api/reset", { method: "POST", body: { scope } });
    }),
  );
}
