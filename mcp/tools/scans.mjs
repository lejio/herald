import { z } from "zod";
import { bridgeFetch, bridgeSse } from "../client.mjs";
import { tool } from "../util.mjs";

export function registerScanTools(server) {
  server.registerTool(
    "start_scan",
    {
      title: "Start scan",
      description:
        "Start a job scan. Streams until done and returns a summary with offer count and logs tail.",
      inputSchema: {
        scanType: z.enum(["portals", "ats-full", "hn", "dayforce", "freehire"]).optional(),
        q: z.string().optional().describe("Freehire search query"),
        q_fields: z.string().optional().describe("Freehire search fields, e.g. title"),
        category: z.string().optional().describe("Freehire categories, comma-separated"),
        skills: z.string().optional().describe("Freehire skills, comma-separated"),
        countries: z.string().optional().describe("Freehire country codes, comma-separated"),
        regions: z.string().optional().describe("Freehire regions, comma-separated"),
        cities: z.string().optional().describe("Freehire cities, comma-separated"),
        work_mode: z.string().optional().describe("Freehire work mode"),
        seniority: z.string().optional().describe("Freehire seniority"),
        employment_type: z.string().optional().describe("Freehire employment type"),
        sort: z.string().optional().describe("Freehire sort field"),
        order: z.string().optional().describe("Freehire sort order: asc or desc"),
        offset: z.number().int().min(0).optional().describe("Freehire result offset"),
        hide_seen: z.boolean().optional().describe("Hide freehire jobs already viewed by this account"),
        salary_min: z.number().optional().describe("Freehire minimum salary"),
        salary_max: z.number().optional().describe("Freehire maximum salary"),
        salary_currency: z.string().optional().describe("Freehire salary currency"),
        posted_within_days: z.number().optional().describe("Freehire posted-within window in days"),
        dryRun: z.boolean().optional(),
        company: z.string().optional(),
        since: z.union([z.string(), z.number()]).optional(),
        limit: z.number().optional(),
        shuffle: z.boolean().optional(),
        seeds: z.array(z.string()).optional(),
        liveness: z.boolean().optional(),
        verify: z.boolean().optional(),
        postedAfter: z.string().optional(),
        postedBefore: z.string().optional(),
        headedFallback: z.boolean().optional(),
        throttle: z.union([z.number(), z.string()]).optional(),
        includeBlacklisted: z.boolean().optional(),
        rediscover404: z.boolean().optional(),
        quiet: z.boolean().optional(),
      },
    },
    tool(async (body) => {
      const offers = [];
      const logs = [];
      const { events, last } = await bridgeSse("/api/scan", {
        body,
        onEvent: (event, data) => {
          if (event === "offer") offers.push(data);
          if (event === "log") logs.push(data);
        },
      });
      if (last?.event === "error") {
        const err = new Error(last.data?.message || "Scan failed");
        err.code = last.data?.code;
        throw err;
      }
      return {
        done: last?.data ?? null,
        offerCount: offers.length,
        offers: offers.slice(0, 50),
        logTail: logs.slice(-40),
        eventCount: events.length,
      };
    }),
  );

  server.registerTool(
    "cancel_scan",
    {
      title: "Cancel scan",
      description: "Cancel the active scan if one is running.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/scan/cancel", { method: "POST", body: {} })),
  );

  server.registerTool(
    "get_active_scan",
    {
      title: "Active scan",
      description: "Get the currently active scan and session info.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/scan/active")),
  );

  server.registerTool(
    "list_scan_history",
    {
      title: "Scan history",
      description: "List recent scan runs.",
      inputSchema: { limit: z.number().int().min(1).max(100).optional() },
    },
    tool(async ({ limit }) =>
      bridgeFetch("/api/scan/history", { query: limit ? { limit } : {} }),
    ),
  );

  server.registerTool(
    "get_scan_run",
    {
      title: "Get scan run",
      description: "Get one scan history run by id.",
      inputSchema: { runId: z.string() },
    },
    tool(async ({ runId }) => bridgeFetch(`/api/scan/history/${encodeURIComponent(runId)}`)),
  );

  server.registerTool(
    "get_scan_yield",
    {
      title: "Scan yield",
      description: "Yield / productivity summary across scans.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/scan/yield")),
  );

  server.registerTool(
    "list_schedules",
    {
      title: "List schedules",
      description: "List scheduled scans.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/schedules")),
  );

  server.registerTool(
    "create_schedule",
    {
      title: "Create/update schedule",
      description: "Create or upsert a scheduled scan. Pass schedule fields (id optional for update).",
      inputSchema: {
        id: z.string().optional(),
        name: z.string().optional(),
        enabled: z.boolean().optional(),
        cadence: z.unknown().optional(),
        scan: z.unknown().optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
      },
    },
    tool(async (args) => {
      const body = args.payload && typeof args.payload === "object" ? args.payload : { ...args };
      delete body.payload;
      return bridgeFetch("/api/schedules", { method: "POST", body });
    }),
  );

  server.registerTool(
    "delete_schedule",
    {
      title: "Delete schedule",
      description: "Delete a schedule by id.",
      inputSchema: { id: z.string() },
    },
    tool(async ({ id }) =>
      bridgeFetch(`/api/schedules/${encodeURIComponent(id)}`, { method: "DELETE" }),
    ),
  );

  server.registerTool(
    "run_schedule",
    {
      title: "Run schedule",
      description: "Run one schedule immediately by id.",
      inputSchema: { id: z.string() },
    },
    tool(async ({ id }) =>
      bridgeFetch(`/api/schedules/${encodeURIComponent(id)}/run`, { method: "POST", body: {} }),
    ),
  );

  server.registerTool(
    "run_due_schedules",
    {
      title: "Run due schedules",
      description: "Run all schedules that are currently due.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/schedules/run-due", { method: "POST", body: {} })),
  );

  server.registerTool(
    "list_activity",
    {
      title: "List activity",
      description: "List activity log entries with optional filters.",
      inputSchema: {
        kind: z.string().optional(),
        q: z.string().optional(),
        before: z.number().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    tool(async (args) => bridgeFetch("/api/activity", { query: args })),
  );

  server.registerTool(
    "list_running_activity",
    {
      title: "Running activity",
      description: "List currently running long activities (scans, verifies, etc.).",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/activity/running")),
  );
}
