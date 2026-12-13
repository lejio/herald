/** Shared zod helpers with descriptions for MCP tool params. */
import { z } from "zod";

export const jobStatus = z
  .string()
  .describe(
    "Pipeline status string: inbox | evaluate | ready | applied | interview | rejected | accepted | skip. Alias skipped→skip.",
  );

export const jobId = z.number().int().describe("Inbox/pipeline job id (integer)");

export const confirm = z
  .boolean()
  .describe("Must be true to proceed with a destructive action");

export const sid = z.string().describe("Apply session id from list_apply_sessions / start_apply_session");

export const cvId = z.string().describe("CV id from list_cvs");

export const portalKind = z
  .enum(["tracked_companies", "job_boards"])
  .optional()
  .describe("Portal list: tracked_companies (career pages) or job_boards");
