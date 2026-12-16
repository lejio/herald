import { z } from "zod";
import { bridgeFetch } from "../client.mjs";
import { tool } from "../util.mjs";

export function registerProfileTools(server) {
  server.registerTool(
    "get_profile",
    {
      title: "Get profile",
      description:
        "Read the saved application profile plus onboarding state. Voluntary self-ID is included; treat it carefully.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/profile")),
  );

  server.registerTool(
    "update_profile",
    {
      title: "Update profile",
      description: "Replace/update identity, contact and application answers. Pass the full or partial profile object. Once a Master CV is saved, headline, bio, currentTitle, currentCompany, education and skills are read from it; edit those in CVs → Master CV.",
      inputSchema: {
        profile: z.record(z.string(), z.unknown()),
      },
    },
    tool(async ({ profile }) =>
      bridgeFetch("/api/profile", { method: "PUT", body: { profile } }),
    ),
  );

  server.registerTool(
    "get_onboarding",
    {
      title: "Get onboarding state",
      description: "Read onboarding completion and step from the profile endpoint.",
      inputSchema: {},
    },
    tool(async () => {
      const p = await bridgeFetch("/api/profile");
      return {
        onboardingCompleted: p.onboardingCompleted,
        onboardingStep: p.onboardingStep,
        completeness: p.completeness,
      };
    }),
  );

  server.registerTool(
    "set_onboarding_step",
    {
      title: "Set onboarding step",
      description: "Save the current onboarding wizard step.",
      inputSchema: { step: z.union([z.string(), z.number()]) },
    },
    tool(async ({ step }) =>
      bridgeFetch("/api/onboarding/step", { method: "PUT", body: { step } }),
    ),
  );

  server.registerTool(
    "complete_onboarding",
    {
      title: "Complete onboarding",
      description: "Mark onboarding as completed.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/onboarding/complete", { method: "POST", body: {} })),
  );

  server.registerTool(
    "reset_onboarding",
    {
      title: "Reset onboarding",
      description: "Reset onboarding so the wizard shows again. Requires confirm: true.",
      inputSchema: { confirm: z.boolean() },
    },
    tool(async ({ confirm }) => {
      if (confirm !== true) {
        const err = new Error("Refusing to reset onboarding without confirm: true");
        err.code = "CONFIRM_REQUIRED";
        throw err;
      }
      return bridgeFetch("/api/onboarding/reset", { method: "POST", body: {} });
    }),
  );

  server.registerTool(
    "get_preferences",
    {
      title: "Get preferences",
      description: "Read scan/job-search preferences (filters on portals).",
      inputSchema: {},
    },
    tool(async () => {
      const portals = await bridgeFetch("/api/portals");
      return {
        title_filter: portals.title_filter ?? null,
        location_filter: portals.location_filter ?? null,
        salary_filter: portals.salary_filter ?? null,
        max_posting_age_days: portals.max_posting_age_days ?? null,
      };
    }),
  );

  server.registerTool(
    "update_preferences",
    {
      title: "Update preferences",
      description:
        "Update Discover → Job preferences filters (title/location/salary/age). Same as set_scan_filters.",
      inputSchema: {
        title_filter: z.unknown().optional(),
        location_filter: z.unknown().optional(),
        salary_filter: z.unknown().optional(),
        max_posting_age_days: z.number().nullable().optional(),
        patch: z.record(z.string(), z.unknown()).optional(),
      },
    },
    tool(async (args) => {
      if (args.patch) {
        return bridgeFetch("/api/assistant/preferences", {
          method: "POST",
          body: { patch: args.patch },
        });
      }
      const body = { ...args };
      delete body.patch;
      return bridgeFetch("/api/portals/filters", { method: "PUT", body });
    }),
  );

  server.registerTool(
    "list_cvs",
    {
      title: "List CVs",
      description: "List uploaded / favourite CVs.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/profile/cvs")),
  );

  server.registerTool(
    "get_cv",
    {
      title: "Get CV",
      description: "Get CV metadata, or include base64 content when content=true.",
      inputSchema: {
        cvId: z.string(),
        content: z.boolean().optional(),
      },
    },
    tool(async ({ cvId, content }) =>
      bridgeFetch(`/api/profile/cvs/${encodeURIComponent(cvId)}`, {
        query: content ? { content: "1" } : {},
      }),
    ),
  );

  server.registerTool(
    "upload_cv",
    {
      title: "Upload CV",
      description: "Register a CV from base64 file bytes.",
      inputSchema: {
        name: z.string(),
        base64: z.string(),
        label: z.string().optional(),
        tags: z.array(z.string()).optional(),
        makeDefault: z.boolean().optional(),
      },
    },
    tool(async (body) => bridgeFetch("/api/profile/cvs", { method: "POST", body })),
  );

  server.registerTool(
    "update_cv",
    {
      title: "Update CV",
      description: "Patch CV label/tags/default/name/base64.",
      inputSchema: {
        cvId: z.string(),
        label: z.string().optional(),
        tags: z.array(z.string()).optional(),
        makeDefault: z.boolean().optional(),
        name: z.string().optional(),
        base64: z.string().optional(),
      },
    },
    tool(async ({ cvId, ...body }) =>
      bridgeFetch(`/api/profile/cvs/${encodeURIComponent(cvId)}`, {
        method: "PATCH",
        body,
      }),
    ),
  );

  server.registerTool(
    "delete_cv",
    {
      title: "Delete CV",
      description: "Delete a CV by id. Requires confirm: true.",
      inputSchema: { cvId: z.string(), confirm: z.boolean() },
    },
    tool(async ({ cvId, confirm }) => {
      if (confirm !== true) {
        const err = new Error("Refusing to delete CV without confirm: true");
        err.code = "CONFIRM_REQUIRED";
        throw err;
      }
      return bridgeFetch(`/api/profile/cvs/${encodeURIComponent(cvId)}`, {
        method: "DELETE",
      });
    }),
  );

  server.registerTool(
    "rebuild_cv",
    {
      title: "Rebuild generated CV",
      description: "Rebuild a stale generated favourite CV from the master.",
      inputSchema: { cvId: z.string() },
    },
    tool(async ({ cvId }) =>
      bridgeFetch(`/api/profile/cvs/${encodeURIComponent(cvId)}/rebuild`, {
        method: "POST",
        body: {},
      }),
    ),
  );

  server.registerTool(
    "get_cv_text",
    {
      title: "Get CV text",
      description:
        "Extract plain text from a CV. Omit cvId to use the default CV.",
      inputSchema: { cvId: z.string().optional() },
    },
    tool(async ({ cvId }) => {
      if (!cvId) {
        const { cvs } = await bridgeFetch("/api/profile/cvs");
        const def = (cvs || []).find((c) => c.isDefault) || cvs?.[0];
        if (!def?.id) {
          const err = new Error("No CV saved");
          err.status = 404;
          throw err;
        }
        cvId = def.id;
      }
      return bridgeFetch(`/api/profile/cvs/${encodeURIComponent(cvId)}/text`);
    }),
  );

  server.registerTool(
    "get_master_cv",
    {
      title: "Get master CV",
      description: "Read the master CV markdown/record used by the studio.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/cv/master")),
  );

  server.registerTool(
    "update_master_cv",
    {
      title: "Update master CV",
      description: "Write the master CV document.",
      inputSchema: { master: z.unknown() },
    },
    tool(async ({ master }) =>
      bridgeFetch("/api/cv/master", { method: "PUT", body: { master } }),
    ),
  );

  server.registerTool(
    "import_master_cv",
    {
      title: "Import into master CV",
      description: "AI-import a favourite CV into the master record (optional cvId).",
      inputSchema: { cvId: z.string().optional() },
    },
    tool(async (body) =>
      bridgeFetch("/api/cv/master/import", { method: "POST", body }),
    ),
  );

  server.registerTool(
    "preview_cv_pdf",
    {
      title: "Preview CV PDF",
      description: "Render a live PDF preview from recipe/master. Returns base64 PDF.",
      inputSchema: {
        recipe: z.unknown().optional(),
        master: z.unknown().optional(),
      },
    },
    tool(async (body) => bridgeFetch("/api/cv/preview", { method: "POST", body })),
  );

  server.registerTool(
    "save_cv_favourite",
    {
      title: "Save CV favourite",
      description: "Save a generated CV into favourites.",
      inputSchema: {
        recipe: z.unknown().optional(),
        label: z.string().optional(),
        favourite: z.boolean().optional(),
        makeDefault: z.boolean().optional(),
        replaceId: z.string().optional(),
      },
    },
    tool(async (body) => bridgeFetch("/api/cv/save", { method: "POST", body })),
  );
}
