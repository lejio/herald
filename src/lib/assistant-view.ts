import type { ChatMessage } from "@/api";

export type TimelineItem =
  | { type: "user"; key: string; text: string }
  | { type: "assistant"; key: string; text: string }
  | { type: "activity"; key: string; text: string; tone: "ok" | "muted" | "error" };

function parse(content: string | undefined): Record<string, any> | null {
  if (!content) return null;
  try {
    const v = JSON.parse(content);
    return v && typeof v === "object" ? v : null;
  } catch {
    return null;
  }
}

/** One short line describing what a tool call did, or null to hide it. */
export function describeToolActivity(
  name: string,
  args: Record<string, any>,
  result: Record<string, any> | null,
): { text: string; tone: "ok" | "muted" | "error" } | null {
  if (!result) return null; // not answered yet (waiting on the user)
  if (result.skipped) return null;
  if (result.error) {
    return { text: `${LABELS[name] ?? name} didn't work: ${String(result.error).slice(0, 140)}`, tone: "error" };
  }
  switch (name) {
    case "get_profile":
      return { text: "Read your profile", tone: "muted" };
    case "list_cvs":
      return { text: "Looked at your CVs", tone: "muted" };
    case "get_cv_text":
      return { text: `Read your CV${result.label ? ` (${result.label})` : ""}`, tone: "muted" };
    case "list_jobs":
      return { text: "Checked your jobs", tone: "muted" };
    case "get_job":
      return { text: `Read the job${result.company ? ` at ${result.company}` : ""}`, tone: "muted" };
    case "recall_memory":
      return { text: "Checked memory", tone: "muted" };
    case "navigate":
      return { text: `Opened ${String(result.went ?? "page")}`, tone: "ok" };
    case "apply_get_fields":
      return { text: "Read the application form", tone: "muted" };
    case "apply_fill_fields": {
      const n = Array.isArray(result.filled) ? result.filled.length : 0;
      const s = Array.isArray(result.skipped) ? result.skipped.length : 0;
      return {
        text: `Filled ${n} field${n === 1 ? "" : "s"}${s ? `, skipped ${s}` : ""}`,
        tone: n ? "ok" : "muted",
      };
    }
    case "apply_attach_cv":
      return { text: "Attached your CV", tone: "ok" };
    case "apply_autofill_profile": {
      const n = Number(result.filled) || 0;
      return { text: `Autofilled ${n} field${n === 1 ? "" : "s"} from your profile`, tone: n ? "ok" : "muted" };
    }
    case "apply_plan_answers": {
      const n = result.answers && typeof result.answers === "object" ? Object.keys(result.answers).length : 0;
      return { text: `Drafted ${n} answer${n === 1 ? "" : "s"}`, tone: n ? "ok" : "muted" };
    }
    case "apply_focus_field":
      return { text: "Moved to a field", tone: "muted" };
    case "get_preferences":
      return { text: "Read your preferences", tone: "muted" };
    case "propose_preferences_update":
      return result.saved
        ? { text: "Updated your preferences", tone: "ok" }
        : { text: "Preferences left unchanged", tone: "muted" };
    case "propose_memory":
      return result.saved
        ? { text: `Saved to memory: ${String(args.key ?? result.memory?.key ?? "")}`, tone: "ok" }
        : { text: "Not saved to memory", tone: "muted" };
    case "propose_profile_update":
      return result.saved
        ? {
            text: `Updated your profile${
              Array.isArray(result.savedTo) && result.savedTo.length
                ? ` (${result.savedTo.map((s: { label: string }) => s.label).join(", ")})`
                : ""
            }`,
            tone: "ok",
          }
        : { text: "Profile left unchanged", tone: "muted" };
    default:
      return null;
  }
}

const LABELS: Record<string, string> = {
  navigate: "Navigation",
  apply_fill_fields: "Filling the form",
  apply_attach_cv: "Attaching the CV",
  apply_autofill_profile: "Autofill",
  apply_plan_answers: "Drafting answers",
  apply_get_fields: "Reading the form",
  apply_focus_field: "Moving to the field",
  get_cv_text: "Reading the CV",
  get_job: "Reading the job",
  propose_memory: "Saving to memory",
  propose_profile_update: "Updating the profile",
  propose_preferences_update: "Updating preferences",
};

/** Turn the OpenAI-format history into what the panel shows. */
export function buildTimeline(messages: ChatMessage[]): TimelineItem[] {
  const results = new Map<string, Record<string, any> | null>();
  for (const m of messages) {
    if (m.role === "tool") results.set(m.tool_call_id, parse(m.content));
  }
  const out: TimelineItem[] = [];
  messages.forEach((m, i) => {
    if (m.role === "user") {
      out.push({ type: "user", key: `u${i}`, text: m.content });
    } else if (m.role === "assistant") {
      if (m.content?.trim()) out.push({ type: "assistant", key: `a${i}`, text: m.content });
      for (const call of m.tool_calls ?? []) {
        const args = parse(call.function.arguments) ?? {};
        const info = describeToolActivity(call.function.name, args, results.get(call.id) ?? null);
        if (info) out.push({ type: "activity", key: `t${call.id}`, ...info });
      }
    }
  });
  return out;
}

/** "path: value" lines describing a profile patch, for the confirmation card. */
export function flattenPatch(patch: unknown, prefix = ""): string[] {
  if (patch == null || typeof patch !== "object") return [];
  const lines: string[] = [];
  if (Array.isArray(patch)) {
    patch.forEach((item, i) => {
      if (item && typeof item === "object") lines.push(...flattenPatch(item, `${prefix}[${i + 1}]`));
      else lines.push(`${prefix}[${i + 1}]: ${String(item)}`);
    });
    return lines;
  }
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object") lines.push(...flattenPatch(v, path));
    else lines.push(`${path}: ${String(v)}`);
  }
  return lines;
}

/** "field: + added, - removed" lines for a preferences patch. */
export function describePrefsPatch(patch: unknown): string[] {
  if (!patch || typeof patch !== "object") return [];
  const lines: string[] = [];
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as { add?: string[]; remove?: string[]; set?: string[] };
      const parts = [
        o.set ? `set to ${o.set.join(", ") || "(empty)"}` : "",
        o.add?.length ? `+ ${o.add.join(", ")}` : "",
        o.remove?.length ? `- ${o.remove.join(", ")}` : "",
      ].filter(Boolean);
      lines.push(`${k}: ${parts.join("; ")}`);
    } else {
      lines.push(`${k}: ${v === null ? "no limit" : String(v)}`);
    }
  }
  return lines;
}
