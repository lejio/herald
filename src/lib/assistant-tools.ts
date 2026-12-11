/**
 * Client-side tools for the assistant: the model asks, the UI does.
 *
 * Everything here is deliberately conservative:
 *  - navigation only reaches routes the router itself would produce;
 *  - form filling never touches password / file fields, never overwrites a
 *    filled field unless asked, and only writes values the field accepts;
 *  - there is no way to submit an application from here.
 */

import type { ApplyField } from "@/api";
import { parseHash, routeToHash, type AppRoute } from "@/lib/routing";

export type ToolResult = Record<string, unknown>;

/** What Apply mode lets the assistant do to the open form. */
export type ApplyBridge = {
  jobId: number | null;
  fields(): ApplyField[];
  /** Set one field; resolves with the form's fields afterwards. */
  setField(index: number, value: string | boolean): Promise<ApplyField[]>;
  attachCv(index: number, cvId?: string): Promise<void>;
  /** Runs the built-in profile autofill; resolves with how many it filled. */
  autofill(): Promise<number>;
  focus(index: number): Promise<void>;
};

export type ToolEnv = {
  go: (route: AppRoute) => void;
  apply: ApplyBridge | null;
};

const hasValue = (f: ApplyField) =>
  f.kind === "checkbox" ? f.value === true : String(f.value ?? "").trim() !== "";

const NOT_IN_APPLY = {
  error:
    "The user isn't in Apply mode, so there is no form to work on. Offer to open a job's Apply mode (navigate with section 'apply' and a jobId).",
};

// ---------------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------------

/** Turn model arguments into a real route, or explain why not. */
export function routeFromArgs(args: Record<string, unknown>): { route: AppRoute } | { error: string } {
  const section = String(args.section ?? "");
  const str = (k: string) => (args[k] == null ? undefined : String(args[k]));
  let hash: string;
  switch (section) {
    case "home":
      hash = "#/home";
      break;
    case "pipeline":
      hash = `#/pipeline/${str("status") ?? "inbox"}`;
      break;
    case "discover":
      hash = str("sub") && str("sub") !== "scans" ? `#/discover/${str("sub")}` : "#/discover";
      break;
    case "sources":
      hash = `#/sources/${str("kind") ?? "companies"}${str("slug") ? `/${str("slug")}` : ""}`;
      break;
    case "preferences":
      hash = "#/preferences";
      break;
    case "cvs":
      hash = str("part") ? `#/cvs/${str("part")}` : "#/cvs";
      break;
    case "profile":
      // CVs moved out of the profile; keep old requests working.
      hash = str("part") === "cvs" ? "#/cvs" : str("part") ? `#/profile/${str("part")}` : "#/profile";
      break;
    case "settings":
      hash = str("part") && str("part") !== "general" ? `#/settings/${str("part")}` : "#/settings";
      break;
    case "apply": {
      const id = Number(args.jobId);
      if (!Number.isInteger(id) || id <= 0) return { error: "apply needs a numeric jobId." };
      hash = `#/apply/${id}`;
      break;
    }
    default:
      return { error: `Unknown section "${section}".` };
  }
  const route = parseHash(hash);
  // The router silently falls back for unknown parts; treat that as invalid.
  if (routeToHash(route) !== hash) {
    return { error: `"${hash}" isn't a page in this app.` };
  }
  return { route };
}

export function describeRoute(route: AppRoute): string {
  return routeToHash(route).replace(/^#\//, "");
}

// ---------------------------------------------------------------------------
// Apply form
// ---------------------------------------------------------------------------

export function summarizeFields(fields: ApplyField[]) {
  return fields.map((f) => ({
    index: f.index,
    label: f.label || f.name,
    kind: f.kind,
    required: f.required,
    value: f.kind === "password" ? "" : f.value,
    filled: hasValue(f),
    ...(f.options?.length
      ? { options: f.options.slice(0, 40).map((o) => ({ value: o.value, label: o.label })) }
      : {}),
    ...(f.unsupported ? { unsupported: true } : {}),
  }));
}

/** Coerce a model-supplied value to something the field accepts. */
export function coerceFieldValue(
  f: ApplyField,
  value: unknown,
): { value: string | boolean } | { error: string } {
  if (f.kind === "checkbox") {
    if (typeof value === "boolean") return { value };
    const v = String(value).trim().toLowerCase();
    if (["true", "yes", "y", "1", "checked"].includes(v)) return { value: true };
    if (["false", "no", "n", "0", "unchecked"].includes(v)) return { value: false };
    return { error: "expects true or false" };
  }
  const text = String(value ?? "").trim();
  if (!text) return { error: "empty value" };
  if (f.kind === "select" || f.kind === "radio") {
    const opts = f.options ?? [];
    const lower = text.toLowerCase();
    const hit =
      opts.find((o) => o.value === text) ??
      opts.find((o) => o.label.trim().toLowerCase() === lower) ??
      opts.find((o) => o.value.toLowerCase() === lower);
    if (!hit) {
      return {
        error: `not one of the options (${opts
          .slice(0, 12)
          .map((o) => o.label || o.value)
          .join(", ")})`,
      };
    }
    return { value: hit.value };
  }
  return { value: text };
}

async function fillFields(apply: ApplyBridge, args: Record<string, unknown>): Promise<ToolResult> {
  const items = Array.isArray(args.fields) ? (args.fields as Array<{ index?: unknown; value?: unknown }>) : [];
  if (!items.length) return { error: "No fields given." };
  const overwrite = args.overwrite === true;
  const filled: number[] = [];
  const skipped: Array<{ index: unknown; reason: string }> = [];
  let fields = apply.fields();
  for (const item of items.slice(0, 60)) {
    const index = Number(item.index);
    const f = fields.find((x) => x.index === index);
    if (!f) {
      skipped.push({ index: item.index, reason: "no such field" });
      continue;
    }
    if (f.kind === "password") {
      skipped.push({ index, reason: "password fields are never filled" });
      continue;
    }
    if (f.kind === "file") {
      skipped.push({ index, reason: "file field: use apply_attach_cv" });
      continue;
    }
    if (f.unsupported) {
      skipped.push({ index, reason: "this field can't be filled automatically" });
      continue;
    }
    if (hasValue(f) && !overwrite) {
      skipped.push({ index, reason: "already filled" });
      continue;
    }
    const c = coerceFieldValue(f, item.value);
    if ("error" in c) {
      skipped.push({ index, reason: c.error });
      continue;
    }
    try {
      fields = await apply.setField(index, c.value);
      filled.push(index);
    } catch (err) {
      skipped.push({ index, reason: err instanceof Error ? err.message : String(err) });
    }
  }
  return { filled, skipped, fields: summarizeFields(fields).filter((f) => !f.filled && f.required) };
}

/** Run one client tool. Errors become `{ error }` for the model to read. */
export async function runClientTool(
  name: string,
  args: Record<string, unknown>,
  env: ToolEnv,
): Promise<ToolResult> {
  try {
    switch (name) {
      case "navigate": {
        const r = routeFromArgs(args);
        if ("error" in r) return r;
        env.go(r.route);
        return { ok: true, went: describeRoute(r.route) };
      }
      case "apply_get_fields": {
        if (!env.apply) return NOT_IN_APPLY;
        return { jobId: env.apply.jobId, fields: summarizeFields(env.apply.fields()) };
      }
      case "apply_fill_fields": {
        if (!env.apply) return NOT_IN_APPLY;
        return await fillFields(env.apply, args);
      }
      case "apply_attach_cv": {
        if (!env.apply) return NOT_IN_APPLY;
        const index = Number(args.index);
        const f = env.apply.fields().find((x) => x.index === index);
        if (!f) return { error: "No such field." };
        if (f.kind !== "file") return { error: "That field isn't a file upload." };
        await env.apply.attachCv(index, args.cvId ? String(args.cvId) : undefined);
        return { ok: true };
      }
      case "apply_autofill_profile": {
        if (!env.apply) return NOT_IN_APPLY;
        const filled = await env.apply.autofill();
        return { filled, remainingRequired: summarizeFields(env.apply.fields()).filter((f) => f.required && !f.filled) };
      }
      case "apply_plan_answers": {
        if (!env.apply) return NOT_IN_APPLY;
        const jobId = env.apply.jobId;
        if (!jobId) return { error: "No job is open in Apply mode." };
        const { api } = await import("@/api");
        const planned = await api.planApplyAnswers({
          jobId,
          cvId: args.cvId ? String(args.cvId) : undefined,
          fields: summarizeFields(env.apply.fields()).map((f) => ({
            index: f.index,
            kind: f.kind,
            label: f.label,
            required: f.required,
            options: f.options,
            value: f.value,
            filled: f.filled,
          })),
        });
        // Prefer apply_fill_fields for writing; return drafts for the model to review.
        return planned;
      }
      case "apply_focus_field": {
        if (!env.apply) return NOT_IN_APPLY;
        await env.apply.focus(Number(args.index));
        return { ok: true };
      }
      default:
        return { error: `Unknown tool "${name}".` };
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

// ---------------------------------------------------------------------------
// Profile updates
// ---------------------------------------------------------------------------

const SECTION_OF_KEY: Record<string, { part: string; label: string }> = {
  profileName: { part: "basics", label: "Basics" },
  firstName: { part: "basics", label: "Basics" },
  middleName: { part: "basics", label: "Basics" },
  lastName: { part: "basics", label: "Basics" },
  preferredName: { part: "basics", label: "Basics" },
  pronouns: { part: "basics", label: "Basics" },
  headline: { part: "basics", label: "Basics" },
  bio: { part: "basics", label: "Basics" },
  email: { part: "contact", label: "Contact and location" },
  phone: { part: "contact", label: "Contact and location" },
  location: { part: "contact", label: "Contact and location" },
  timezone: { part: "contact", label: "Contact and location" },
  willingToRelocate: { part: "contact", label: "Contact and location" },
  address: { part: "contact", label: "Contact and location" },
  website: { part: "links", label: "Links" },
  portfolio: { part: "links", label: "Links" },
  linkedin: { part: "links", label: "Links" },
  github: { part: "links", label: "Links" },
  links: { part: "links", label: "Links" },
  authorization: { part: "authorization", label: "Work authorization" },
  background: { part: "background", label: "Background" },
  selfId: { part: "selfid", label: "Self-ID" },
  answers: { part: "answers", label: "Answer bank" },
};

/** Where on the Profile page a patch landed (for "saved to ..." messages). */
export function profileSectionsFor(patch: Record<string, unknown>) {
  const seen = new Map<string, string>();
  for (const key of Object.keys(patch)) {
    const s = SECTION_OF_KEY[key];
    if (s) seen.set(s.part, s.label);
  }
  return [...seen].map(([part, label]) => ({ part, label }));
}

/**
 * Leaves of `patch` that the saved profile doesn't hold. Used to make sure a
 * "saved" report is true: the bridge normalises and may drop what it can't use.
 */
export function unsavedLeaves(patch: unknown, saved: unknown, path = ""): string[] {
  if (Array.isArray(patch)) {
    if (!Array.isArray(saved) || saved.length < patch.length) return [path || "(list)"];
    return patch.flatMap((item, i) => unsavedLeaves(item, saved[i], `${path}[${i + 1}]`));
  }
  if (patch && typeof patch === "object") {
    const s = (saved && typeof saved === "object" ? saved : {}) as Record<string, unknown>;
    return Object.entries(patch as Record<string, unknown>).flatMap(([k, v]) =>
      unsavedLeaves(v, s[k], path ? `${path}.${k}` : k),
    );
  }
  return String(saved ?? "").trim() === String(patch ?? "").trim() ? [] : [path];
}
