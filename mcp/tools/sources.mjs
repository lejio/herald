import { z } from "zod";
import { bridgeFetch } from "../client.mjs";
import { tool } from "../util.mjs";

const Kind = z.enum(["tracked_companies", "job_boards"]).optional();

export function registerSourceTools(server) {
  server.registerTool(
    "get_portals",
    {
      title: "Get portals",
      description: "List tracked companies, job boards, filters, and counts.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/portals")),
  );

  server.registerTool(
    "upsert_portal",
    {
      title: "Upsert portal",
      description: "Create or update a portal entry (company career page or job board).",
      inputSchema: {
        kind: Kind,
        entry: z.record(z.string(), z.unknown()),
        index: z.number().int().optional(),
      },
    },
    tool(async (body) => bridgeFetch("/api/portals", { method: "POST", body })),
  );

  server.registerTool(
    "delete_portal",
    {
      title: "Delete portal",
      description: "Delete a portal by kind + index.",
      inputSchema: {
        kind: Kind,
        index: z.number().int(),
      },
    },
    tool(async (body) => bridgeFetch("/api/portals", { method: "DELETE", body })),
  );

  server.registerTool(
    "set_portal_enabled",
    {
      title: "Enable/disable portal",
      description: "Enable or disable one portal entry.",
      inputSchema: {
        kind: Kind,
        index: z.number().int(),
        enabled: z.boolean(),
      },
    },
    tool(async (body) =>
      bridgeFetch("/api/portals/enabled", { method: "PATCH", body }),
    ),
  );

  server.registerTool(
    "bulk_set_portals_enabled",
    {
      title: "Bulk enable/disable portals",
      description: "Enable or disable many portals by query and/or indexes.",
      inputSchema: {
        kind: Kind,
        enabled: z.boolean(),
        query: z.string().optional(),
        indexes: z.array(z.number().int()).optional(),
      },
    },
    tool(async (body) =>
      bridgeFetch("/api/portals/bulk-enabled", { method: "PATCH", body }),
    ),
  );

  server.registerTool(
    "set_scan_filters",
    {
      title: "Set scan filters",
      description:
        "Update Preferences / scan filters: title_filter, location_filter, salary_filter, max_posting_age_days.",
      inputSchema: {
        title_filter: z.unknown().optional(),
        location_filter: z.unknown().optional(),
        salary_filter: z.unknown().optional(),
        max_posting_age_days: z.number().nullable().optional(),
      },
    },
    tool(async (body) =>
      bridgeFetch("/api/portals/filters", { method: "PUT", body }),
    ),
  );

  server.registerTool(
    "import_portals",
    {
      title: "Import portals catalog",
      description: "Import the seed portals catalog into the data dir.",
      inputSchema: {
        seedPath: z.string().optional(),
        filtersPath: z.string().optional(),
        backup: z.boolean().optional(),
      },
    },
    tool(async (body) => bridgeFetch("/api/portals/import", { method: "POST", body })),
  );

  server.registerTool(
    "validate_portals",
    {
      title: "Validate portals",
      description: "Validate portal configuration.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/portals/validate", { method: "POST", body: {} })),
  );

  server.registerTool(
    "verify_portals",
    {
      title: "Verify portals",
      description: "Verify portal URLs / health via career-ops scripts.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/portals/verify", { method: "POST", body: {} })),
  );

  server.registerTool(
    "get_portal_health",
    {
      title: "Portal health",
      description: "Latest portal health summary.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/portals/health")),
  );

  server.registerTool(
    "list_companies",
    {
      title: "List companies",
      description: "List/search companies. Set tracked=true for tracked only.",
      inputSchema: {
        q: z.string().optional(),
        tracked: z.boolean().optional(),
      },
    },
    tool(async ({ q, tracked }) =>
      bridgeFetch("/api/companies", {
        query: {
          q,
          tracked: tracked ? "1" : undefined,
        },
      }),
    ),
  );

  server.registerTool(
    "get_company",
    {
      title: "Get company",
      description: "Get company detail by slug.",
      inputSchema: { slug: z.string() },
    },
    tool(async ({ slug }) => bridgeFetch(`/api/companies/${encodeURIComponent(slug)}`)),
  );

  server.registerTool(
    "upsert_company",
    {
      title: "Upsert company",
      description: "Create or update a company record.",
      inputSchema: {
        name: z.string().optional(),
        slug: z.string().optional(),
        website: z.string().optional(),
        careersUrl: z.string().optional(),
        notes: z.string().optional(),
        tracked: z.boolean().optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
      },
    },
    tool(async (args) => {
      const body = args.payload && typeof args.payload === "object" ? args.payload : { ...args };
      delete body.payload;
      return bridgeFetch("/api/companies", { method: "POST", body });
    }),
  );

  server.registerTool(
    "set_company_blacklist",
    {
      title: "Blacklist company",
      description: "Toggle company blacklist by slug.",
      inputSchema: {
        slug: z.string(),
        blacklisted: z.boolean().optional(),
      },
    },
    tool(async ({ slug, blacklisted }) =>
      bridgeFetch(`/api/companies/${encodeURIComponent(slug)}/blacklist`, {
        method: "POST",
        body: { blacklisted: blacklisted !== false },
      }),
    ),
  );

  server.registerTool(
    "import_compass",
    {
      title: "Import Compass companies",
      description: "Import companies from Compass catalog.",
      inputSchema: {},
    },
    tool(async () =>
      bridgeFetch("/api/companies/import-compass", { method: "POST", body: {} }),
    ),
  );

  server.registerTool(
    "get_tracking_settings",
    {
      title: "Get tracking settings",
      description: "Read apply/tracking limits defaults.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/settings/tracking")),
  );

  server.registerTool(
    "set_tracking_settings",
    {
      title: "Set tracking settings",
      description: "Update apply/tracking limit defaults.",
      inputSchema: {
        lifetimeLimit: z.number().optional(),
        periodLimit: z.number().nullable().optional(),
        periodDays: z.number().optional(),
        payload: z.record(z.string(), z.unknown()).optional(),
      },
    },
    tool(async (args) => {
      const body = args.payload && typeof args.payload === "object" ? args.payload : { ...args };
      delete body.payload;
      return bridgeFetch("/api/settings/tracking", { method: "PUT", body });
    }),
  );
}
