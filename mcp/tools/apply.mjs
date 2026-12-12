import { z } from "zod";
import { bridgeFetch, uiCommand } from "../client.mjs";
import { tool } from "../util.mjs";

async function preferUiCommand(name, args) {
  const ctx = await bridgeFetch("/api/ui/context").catch(() => null);
  if (ctx?.context?.uiConnected && ctx.context?.apply?.active) {
    return uiCommand(name, args);
  }
  return null;
}

async function resolveSid(sid) {
  if (sid) return sid;
  const ctx = await bridgeFetch("/api/ui/context").catch(() => null);
  const fromUi = ctx?.context?.apply?.sid;
  if (fromUi) return String(fromUi);
  const list = await bridgeFetch("/api/apply");
  const first = list.sessions?.[0];
  if (!first?.id) {
    const err = new Error(
      "No apply session. Start one with start_apply_session or open Apply mode in the UI.",
    );
    err.code = "NO_APPLY_SESSION";
    throw err;
  }
  return first.id;
}

export function registerApplyTools(server) {
  server.registerTool(
    "list_apply_sessions",
    {
      title: "List apply sessions",
      description: "List active bridge-backed apply sessions (sid, jobId, status).",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/apply")),
  );

  server.registerTool(
    "get_apply_session",
    {
      title: "Get apply session",
      description: "Get one apply session state by sid (fields, status, etc.).",
      inputSchema: { sid: z.string() },
    },
    tool(async ({ sid }) => bridgeFetch(`/api/apply/${encodeURIComponent(sid)}`)),
  );

  server.registerTool(
    "start_apply_session",
    {
      title: "Start apply session",
      description:
        "Open an apply session for a job via the bridge (Chrome/Obscura). For the in-app Apply UI prefer navigate(section=apply, jobId=...).",
      inputSchema: {
        jobId: z.number().int(),
        visible: z.boolean().optional(),
        placement: z.unknown().optional(),
      },
    },
    tool(async ({ jobId, visible, placement }) =>
      bridgeFetch(`/api/jobs/${jobId}/apply/session`, {
        method: "POST",
        body: { visible, placement },
      }),
    ),
  );

  server.registerTool(
    "close_apply_session",
    {
      title: "Close apply session",
      description: "Close a bridge apply session by sid.",
      inputSchema: { sid: z.string() },
    },
    tool(async ({ sid }) =>
      bridgeFetch(`/api/apply/${encodeURIComponent(sid)}`, { method: "DELETE" }),
    ),
  );

  server.registerTool(
    "apply_get_fields",
    {
      title: "Get apply fields",
      description:
        "List fields on the open application form. Uses the live UI when Apply mode is open; otherwise a bridge session sid.",
      inputSchema: { sid: z.string().optional() },
    },
    tool(async ({ sid }) => {
      const viaUi = await preferUiCommand("apply_get_fields", {});
      if (viaUi) return viaUi;
      const id = await resolveSid(sid);
      const res = await bridgeFetch(`/api/apply/${encodeURIComponent(id)}`);
      return { sid: id, session: res.session };
    }),
  );

  server.registerTool(
    "apply_set_field",
    {
      title: "Set apply field",
      description: "Set one form field by index. Prefer apply_fill_fields when using the live UI.",
      inputSchema: {
        index: z.number().int(),
        value: z.union([z.string(), z.boolean()]),
        sid: z.string().optional(),
      },
    },
    tool(async ({ index, value, sid }) => {
      const viaUi = await preferUiCommand("apply_fill_fields", {
        fields: [{ index, value }],
        overwrite: true,
      });
      if (viaUi) return viaUi;
      const id = await resolveSid(sid);
      return bridgeFetch(`/api/apply/${encodeURIComponent(id)}/field`, {
        method: "POST",
        body: { index, value },
      });
    }),
  );

  server.registerTool(
    "apply_fill_fields",
    {
      title: "Fill apply fields",
      description:
        "Fill multiple fields on the open Apply form via the UI command bus (covers Tauri embedded). fields: [{index, value}].",
      inputSchema: {
        fields: z.array(
          z.object({
            index: z.number().int(),
            value: z.union([z.string(), z.boolean()]),
          }),
        ),
        overwrite: z.boolean().optional(),
      },
    },
    tool(async (args) => {
      const viaUi = await preferUiCommand("apply_fill_fields", args);
      if (viaUi) return viaUi;
      const id = await resolveSid();
      const results = [];
      for (const f of args.fields || []) {
        results.push(
          await bridgeFetch(`/api/apply/${encodeURIComponent(id)}/field`, {
            method: "POST",
            body: { index: f.index, value: f.value },
          }),
        );
      }
      return { sid: id, results };
    }),
  );

  server.registerTool(
    "apply_focus_field",
    {
      title: "Focus apply field",
      description: "Focus a field in the apply form / rail by index.",
      inputSchema: {
        index: z.number().int(),
        sid: z.string().optional(),
      },
    },
    tool(async ({ index, sid }) => {
      const viaUi = await preferUiCommand("apply_focus_field", { index });
      if (viaUi) return viaUi;
      const id = await resolveSid(sid);
      return bridgeFetch(`/api/apply/${encodeURIComponent(id)}/focus`, {
        method: "POST",
        body: { index },
      });
    }),
  );

  server.registerTool(
    "apply_fill_profile",
    {
      title: "Autofill from profile",
      description: "Fill matching fields from the saved profile.",
      inputSchema: { sid: z.string().optional() },
    },
    tool(async ({ sid }) => {
      const viaUi = await preferUiCommand("apply_autofill_profile", {});
      if (viaUi) return viaUi;
      const id = await resolveSid(sid);
      return bridgeFetch(`/api/apply/${encodeURIComponent(id)}/fill-profile`, {
        method: "POST",
        body: {},
      });
    }),
  );

  server.registerTool(
    "apply_upload_cv",
    {
      title: "Attach CV to file field",
      description: "Upload a CV into a file field by index. Optional cvId for a specific favourite.",
      inputSchema: {
        index: z.number().int(),
        cvId: z.string().optional(),
        sid: z.string().optional(),
      },
    },
    tool(async ({ index, cvId, sid }) => {
      const viaUi = await preferUiCommand("apply_attach_cv", { index, cvId });
      if (viaUi) return viaUi;
      const id = await resolveSid(sid);
      return bridgeFetch(`/api/apply/${encodeURIComponent(id)}/upload`, {
        method: "POST",
        body: { index, cvId },
      });
    }),
  );

  server.registerTool(
    "apply_list_options",
    {
      title: "List field options",
      description: "Expand/list options for a select/combobox field.",
      inputSchema: {
        index: z.number().int(),
        sid: z.string().optional(),
      },
    },
    tool(async ({ index, sid }) => {
      const id = await resolveSid(sid);
      return bridgeFetch(`/api/apply/${encodeURIComponent(id)}/options`, {
        method: "POST",
        body: { index },
      });
    }),
  );

  server.registerTool(
    "apply_plan_answers",
    {
      title: "Plan apply answers",
      description:
        "AI-draft answers for empty fields. Does not write them; review then apply_fill_fields.",
      inputSchema: {
        jobId: z.number().int().optional(),
        cvId: z.string().optional(),
        fields: z.array(z.record(z.string(), z.unknown())).optional(),
        sid: z.string().optional(),
      },
    },
    tool(async (args) => {
      const viaUi = await preferUiCommand("apply_plan_answers", {
        cvId: args.cvId,
      });
      if (viaUi) return viaUi;

      let fields = args.fields;
      let jobId = args.jobId;
      if (!fields) {
        const id = await resolveSid(args.sid);
        const res = await bridgeFetch(`/api/apply/${encodeURIComponent(id)}`);
        fields = res.session?.fields || [];
        jobId = jobId ?? res.session?.jobId;
      }
      if (!jobId) {
        const err = new Error("jobId is required when not in an apply session");
        err.code = "JOB_ID_REQUIRED";
        throw err;
      }
      return bridgeFetch("/api/apply/plan-answers", {
        method: "POST",
        body: { jobId, fields, cvId: args.cvId },
      });
    }),
  );

  server.registerTool(
    "apply_submit",
    {
      title: "Submit application",
      description:
        "Submit the application form. IRREVERSIBLE. Requires confirm: true. Only works on bridge-backed sessions (sid).",
      inputSchema: {
        confirm: z.boolean(),
        sid: z.string().optional(),
        force: z.boolean().optional(),
      },
    },
    tool(async ({ confirm, sid, force }) => {
      if (confirm !== true) {
        const err = new Error(
          "Refusing to submit without confirm: true. Only call this after the user explicitly asks to submit.",
        );
        err.code = "CONFIRM_REQUIRED";
        throw err;
      }
      const id = await resolveSid(sid);
      return bridgeFetch(`/api/apply/${encodeURIComponent(id)}/submit`, {
        method: "POST",
        body: { confirm: true, force },
      });
    }),
  );
}
