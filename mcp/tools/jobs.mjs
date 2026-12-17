import { z } from "zod";
import { bridgeFetch, bridgeSse } from "../client.mjs";
import { tool } from "../util.mjs";

/** Canonical statuses. Also accept common aliases (e.g. skipped → skip). */
const JobStatusInput = z
  .string()
  .describe(
    "Pipeline status: inbox | evaluate | ready | applied | interview | rejected | accepted | skip. Alias: skipped → skip.",
  );

function normalizeJobStatus(status) {
  if (status == null || status === "") return undefined;
  const s = String(status).trim().toLowerCase();
  if (s === "skipped" || s === "skip") return "skip";
  if (
    ["inbox", "evaluate", "ready", "applied", "interview", "rejected", "accepted"].includes(s)
  ) {
    return s;
  }
  const err = new Error(
    `Unknown status "${status}". Use inbox, evaluate, ready, applied, interview, rejected, accepted, or skip.`,
  );
  err.code = "INVALID_STATUS";
  throw err;
}

export function registerJobTools(server) {
  server.registerTool(
    "count_jobs",
    {
      title: "Count jobs by status",
      description:
        "Answer 'how many jobs / applications are skipped|inbox|applied|…?' with pipeline status counts. " +
        "Pass status=skip (or skipped) for skipped applications. Returns { count, status, counts } — use count for the answer. " +
        "Prefer this over list_jobs when you only need a number.",
      inputSchema: {
        status: JobStatusInput.optional().describe(
          "Optional focus status. skip/skipped for skipped apps. Omit to return all counts only.",
        ),
      },
    },
    tool(async (args) => {
      const status = normalizeJobStatus(args.status);
      const data = await bridgeFetch("/api/jobs", {
        query: status ? { status } : {},
      });
      const counts = data.counts || {};
      if (status) {
        return {
          count: Number(counts[status] ?? (data.jobs || []).length),
          status,
          counts,
        };
      }
      return {
        count: null,
        status: "all",
        counts,
        total:
          Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0) ||
          (data.jobs || []).length,
      };
    }),
  );

  server.registerTool(
    "list_jobs",
    {
      title: "List jobs",
      description:
        "List pipeline jobs, optionally filtered by status (inbox, evaluate, ready, applied, interview, rejected, accepted, skip). Use status=skip for skipped jobs (not 'skipped'). Returns jobs, total, and status counts — prefer counts.skip for a skipped total. For count-only questions use count_jobs instead.",
      inputSchema: {
        status: JobStatusInput.optional(),
        query: z.string().optional().describe("Filter by company or role substring"),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    tool(async (args) => {
      const status = normalizeJobStatus(args.status);
      const data = await bridgeFetch("/api/jobs", {
        query: status ? { status } : {},
      });
      let jobs = data.jobs || [];
      if (args.query) {
        const q = String(args.query).toLowerCase();
        jobs = jobs.filter(
          (j) =>
            String(j.company || "")
              .toLowerCase()
              .includes(q) ||
            String(j.role || "")
              .toLowerCase()
              .includes(q) ||
            String(j.url || "")
              .toLowerCase()
              .includes(q),
        );
      }
      if (args.limit) jobs = jobs.slice(0, args.limit);
      return { jobs, counts: data.counts, total: jobs.length, status: status ?? "all" };
    }),
  );

  server.registerTool(
    "get_job",
    {
      title: "Get job",
      description: "Get one job by id from the pipeline (without full JD fetch).",
      inputSchema: { jobId: z.number().int() },
    },
    tool(async ({ jobId }) => {
      const data = await bridgeFetch("/api/jobs");
      const job = (data.jobs || []).find((j) => j.id === jobId);
      if (!job) {
        const err = new Error(`Job ${jobId} not found`);
        err.status = 404;
        throw err;
      }
      return { job, counts: data.counts };
    }),
  );

  server.registerTool(
    "get_job_detail",
    {
      title: "Get job detail",
      description: "Fetch structured job description / detail for a job. Set refresh to re-scrape.",
      inputSchema: {
        jobId: z.number().int(),
        refresh: z.boolean().optional(),
      },
    },
    tool(async ({ jobId, refresh }) =>
      bridgeFetch(`/api/jobs/${jobId}/detail`, {
        query: refresh ? { refresh: "1" } : {},
      }),
    ),
  );

  server.registerTool(
    "set_job_status",
    {
      title: "Set job status",
      description:
        "Move a job in the pipeline (inbox/evaluate/ready/applied/interview/rejected/accepted/skip; alias skipped→skip). Marking applied may hit company apply caps unless force is true.",
      inputSchema: {
        jobId: z.number().int(),
        status: JobStatusInput,
        note: z.string().optional(),
        force: z.boolean().optional(),
      },
    },
    tool(async ({ jobId, status, note, force }) =>
      bridgeFetch(`/api/jobs/${jobId}/status`, {
        method: "PATCH",
        body: { status: normalizeJobStatus(status), note, force },
      }),
    ),
  );

  server.registerTool(
    "capture_job",
    {
      title: "Capture job URL",
      description: "Add a job to the inbox by URL.",
      inputSchema: {
        url: z.string(),
        company: z.string().optional(),
        role: z.string().optional(),
        note: z.string().optional(),
      },
    },
    tool(async (body) => bridgeFetch("/api/capture", { method: "POST", body })),
  );

  server.registerTool(
    "linkedin_import",
    {
      title: "Import LinkedIn alert text",
      description: "Parse pasted LinkedIn job-alert text into inbox jobs.",
      inputSchema: { text: z.string() },
    },
    tool(async ({ text }) => bridgeFetch("/api/linkedin-import", { method: "POST", body: { text } })),
  );

  server.registerTool(
    "verify_inbox_urls",
    {
      title: "Verify inbox URLs",
      description: "Check whether listing URLs are still live. Optionally pass a subset of urls.",
      inputSchema: { urls: z.array(z.string()).optional() },
    },
    tool(async ({ urls }) =>
      bridgeFetch("/api/inbox/verify", { method: "POST", body: urls ? { urls } : {} }),
    ),
  );

  server.registerTool(
    "detect_reposts",
    {
      title: "Detect reposts",
      description: "Scan the inbox for likely reposted listings.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/reposts", { method: "POST", body: {} })),
  );

  server.registerTool(
    "run_liveness",
    {
      title: "Run liveness check",
      description: "Run the discovery liveness check script.",
      inputSchema: {},
    },
    tool(async () => bridgeFetch("/api/liveness", { method: "POST", body: {} })),
  );

  server.registerTool(
    "inbox_action",
    {
      title: "Inbox action",
      description: "Update an inbox item: done, remove, or clear (with url when needed).",
      inputSchema: {
        action: z.enum(["done", "remove", "clear"]),
        url: z.string().optional(),
      },
    },
    tool(async (body) => bridgeFetch("/api/inbox", { method: "POST", body })),
  );

  server.registerTool(
    "clear_inbox",
    {
      title: "Clear inbox",
      description: "Clear the inbox (DELETE /api/inbox).",
      inputSchema: {
        confirm: z.boolean().describe("Must be true to clear the inbox"),
      },
    },
    tool(async ({ confirm }) => {
      if (confirm !== true) {
        const err = new Error("Refusing to clear inbox without confirm: true");
        err.code = "CONFIRM_REQUIRED";
        throw err;
      }
      return bridgeFetch("/api/inbox", { method: "DELETE" });
    }),
  );

  server.registerTool(
    "evaluate_job",
    {
      title: "Evaluate job fit",
      description:
        "Run AI evaluation of a job description. Provide jobId and/or jdText. Waits for the SSE stream to finish.",
      inputSchema: {
        jobId: z.number().int().optional(),
        jdText: z.string().optional(),
        provider: z.string().optional(),
      },
    },
    tool(async (body) => {
      const { events, last } = await bridgeSse("/api/evaluate", { body });
      if (last?.event === "error") {
        const err = new Error(last.data?.message || "Evaluation failed");
        err.code = last.data?.code;
        throw err;
      }
      return {
        evaluation: last?.data?.evaluation ?? null,
        events: events.map((e) => ({ event: e.event, ...e.data })),
      };
    }),
  );

  server.registerTool(
    "get_evaluation",
    {
      title: "Get evaluation",
      description: "Read a saved evaluation by id, or the latest evaluation for a jobId.",
      inputSchema: {
        evaluationId: z.number().int().optional(),
        jobId: z.number().int().optional(),
      },
    },
    tool(async ({ evaluationId, jobId }) => {
      if (evaluationId != null) {
        return bridgeFetch(`/api/evaluations/${evaluationId}`);
      }
      if (jobId != null) {
        return bridgeFetch(`/api/jobs/${jobId}/evaluation`);
      }
      const err = new Error("Provide evaluationId or jobId");
      err.code = "INVALID_ARGS";
      throw err;
    }),
  );

  server.registerTool(
    "generate_tailored_cv",
    {
      title: "Generate tailored CV",
      description:
        "Build a fact-gated CV favourite from the job's evaluation + master CV. Requires a prior evaluate_job.",
      inputSchema: {
        jobId: z.number().int(),
        evaluationId: z.number().int().optional(),
        provider: z.string().optional(),
        force: z.boolean().optional().describe("Bypass score PDF gate"),
      },
    },
    tool(async (body) => {
      const { last } = await bridgeSse("/api/jobs/tailored-cv", { body });
      if (last?.event === "error") {
        const err = new Error(last.data?.message || "Tailored CV failed");
        err.code = last.data?.code;
        throw err;
      }
      return last?.data?.result ?? last?.data ?? null;
    }),
  );

  server.registerTool(
    "draft_cover_letter",
    {
      title: "Draft cover letter",
      description:
        "Draft a cover letter from the job evaluation. Never sends. Requires a prior evaluate_job.",
      inputSchema: {
        jobId: z.number().int(),
        evaluationId: z.number().int().optional(),
        provider: z.string().optional(),
      },
    },
    tool(async (body) => {
      const { last } = await bridgeSse("/api/jobs/cover", { body });
      if (last?.event === "error") {
        const err = new Error(last.data?.message || "Cover draft failed");
        err.code = last.data?.code;
        throw err;
      }
      return last?.data?.result ?? last?.data ?? null;
    }),
  );

  server.registerTool(
    "auto_filter_inbox",
    {
      title: "Auto-filter inbox",
      description:
        "Auto-filter evaluated inbox jobs by score. Below 3 → skip. Above 3.9 → Filtered. With apply=true, those moves are applied.",
      inputSchema: {
        urls: z.array(z.string()).optional(),
        limit: z.number().int().optional(),
        apply: z.boolean().optional(),
      },
    },
    tool(async (body) => {
      const { last } = await bridgeSse("/api/jobs/auto-filter", { body });
      if (last?.event === "error") {
        const err = new Error(last.data?.message || "Auto-filter failed");
        err.code = last.data?.code;
        throw err;
      }
      return last?.data?.result ?? last?.data ?? null;
    }),
  );
}
