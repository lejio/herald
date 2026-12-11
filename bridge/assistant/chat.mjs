/**
 * One assistant "turn": call the model, run server tools inline, and stop
 * when the model needs the UI (client tools / proposals) or has answered.
 *
 * The protocol is stateless. The UI owns the OpenAI-format history and sends
 * it back each time; the bridge streams events:
 *   text    { delta }                      streamed assistant text
 *   status  { id, name, kind }             a tool is running / was requested
 *   append  { messages }                   messages to add to the history
 *   pending { calls: [{ id, name, kind, arguments }] }  UI must run these
 *   done    { awaiting: boolean }
 *   error   { message, code }
 */

import { getEvaluateSettings } from "../evaluate.mjs";
import { getProfile } from "../profile.mjs";
import { listCvs } from "../cvs.mjs";
import { listInboxJobs } from "../db.mjs";
import { streamChat as defaultStreamChat, AssistantLlmError } from "./llm.mjs";
import { buildSystemPrompt } from "./prompt.mjs";
import {
  DEFAULT_PROFILE_ID,
  memoriesForPrompt,
  saveThread,
} from "./memory.mjs";
import {
  TOOL_DEFS,
  FORBIDDEN_TOOL_NAMES,
  parseArgs,
  runServerTool,
  toolKind,
  validateProposal,
} from "./tools.mjs";

export const MAX_STEPS = 8;
const KEEP_FULL_TOOL_RESULTS = 14;
const OLD_TOOL_RESULT_CHARS = 600;
const MAX_CONTENT_CHARS = 20_000;

const ROLES = new Set(["user", "assistant", "tool"]);

/** Whitelist and bound incoming messages so the client can't smuggle a system prompt. */
export function sanitizeMessages(messages) {
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || !ROLES.has(m.role)) continue;
    const msg = { role: m.role };
    if (typeof m.content === "string") msg.content = m.content.slice(0, MAX_CONTENT_CHARS);
    else if (m.content == null) msg.content = m.role === "assistant" ? null : "";
    else msg.content = JSON.stringify(m.content).slice(0, MAX_CONTENT_CHARS);
    if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length) {
      msg.tool_calls = m.tool_calls
        .filter((c) => c && c.id && c.function?.name)
        .map((c) => ({
          id: String(c.id),
          type: "function",
          function: { name: String(c.function.name), arguments: String(c.function.arguments ?? "{}") },
        }));
      if (!msg.tool_calls.length) delete msg.tool_calls;
    }
    if (m.role === "tool") {
      if (!m.tool_call_id) continue;
      msg.tool_call_id = String(m.tool_call_id);
    }
    out.push(msg);
  }
  return out;
}

/**
 * Providers reject histories where an assistant tool call has no result (for
 * example the panel was closed while a confirmation was open). Answer those
 * calls as "no response" and drop orphan tool messages.
 */
export function repairHistory(messages) {
  const out = [];
  let i = 0;
  while (i < messages.length) {
    const m = messages[i];
    if (m.role === "tool") {
      i++; // orphan tool message
      continue;
    }
    out.push(m);
    i++;
    if (m.role !== "assistant" || !m.tool_calls) continue;
    const results = new Map();
    while (i < messages.length && messages[i].role === "tool") {
      results.set(messages[i].tool_call_id, messages[i]);
      i++;
    }
    for (const c of m.tool_calls) {
      out.push(
        results.get(c.id) ?? {
          role: "tool",
          tool_call_id: c.id,
          content: JSON.stringify({ skipped: true, note: "The user didn't respond to this request." }),
        },
      );
    }
  }
  return out;
}

/** Shrink old tool results so long chats (CV text, JDs) stay within budget. */
export function compactHistory(messages) {
  const cutoff = messages.length - KEEP_FULL_TOOL_RESULTS;
  return messages.map((m, i) =>
    m.role === "tool" && i < cutoff && m.content.length > OLD_TOOL_RESULT_CHARS
      ? { ...m, content: `${m.content.slice(0, OLD_TOOL_RESULT_CHARS)}… [trimmed]` }
      : m,
  );
}

/**
 * @param {{
 *   messages: any[],
 *   context?: any,
 *   profileId?: string,
 *   emit: (event: string, data: any) => void,
 *   signal?: AbortSignal,
 *   deps?: { streamChat?: Function, getSettings?: Function },
 * }} p
 */
export async function runAssistantTurn({
  messages,
  context = {},
  profileId = DEFAULT_PROFILE_ID,
  emit,
  signal,
  deps = {},
}) {
  const streamChat = deps.streamChat || defaultStreamChat;
  const getSettings = deps.getSettings || getEvaluateSettings;

  const incoming = repairHistory(sanitizeMessages(messages));
  const appended = [];
  const push = (...msgs) => {
    appended.push(...msgs);
    emit("append", { messages: msgs });
  };

  try {
    const settings = getSettings();
    const cvs = await listCvs().catch(() => []);
    const jobId = context?.apply?.active ? Number(context.apply.jobId) : null;
    const job = jobId
      ? listInboxJobs({ includeDone: true }).find((j) => j.id === jobId) ?? null
      : null;

    for (let step = 0; step < MAX_STEPS; step++) {
      if (signal?.aborted) return;
      // Rebuilt every step so a saved memory shows up right away.
      const system = buildSystemPrompt({
        profile: getProfile(),
        memories: memoriesForPrompt(profileId),
        context,
        job,
        cvCount: cvs.length,
      });
      const history = compactHistory([...incoming, ...appended]);

      const res = await streamChat({
        settings,
        messages: [{ role: "system", content: system }, ...history],
        tools: TOOL_DEFS,
        signal,
        onText: (delta) => emit("text", { delta }),
      });

      /** @type {any} */
      const assistant = { role: "assistant", content: res.content || null };
      if (res.toolCalls.length) {
        assistant.tool_calls = res.toolCalls.map((c, i) => ({
          id: c.id || `call_${Date.now()}_${step}_${i}`,
          type: "function",
          function: { name: c.name, arguments: c.arguments || "{}" },
        }));
      }
      push(assistant);

      if (!assistant.tool_calls) {
        emit("done", { awaiting: false });
        return;
      }

      const pending = [];
      for (const call of assistant.tool_calls) {
        const name = call.function.name;
        const kind = FORBIDDEN_TOOL_NAMES.includes(name) ? null : toolKind(name);
        let args;
        try {
          args = parseArgs(call.function.arguments);
        } catch (err) {
          push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: `Invalid arguments: ${err?.message || err}` }) });
          continue;
        }
        if (!kind) {
          push({ role: "tool", tool_call_id: call.id, content: JSON.stringify({ error: `Unknown tool "${name}". Applications can only be submitted by the user.` }) });
          continue;
        }
        emit("status", { id: call.id, name, kind });
        if (kind === "server") {
          const result = await runServerTool(name, args, { profileId });
          push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
        } else if (kind === "proposal") {
          const bad = validateProposal(name, args);
          if (bad) push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(bad) });
          else pending.push({ id: call.id, name, kind, arguments: args });
        } else {
          pending.push({ id: call.id, name, kind, arguments: args });
        }
      }

      if (pending.length) {
        emit("pending", { calls: pending });
        emit("done", { awaiting: true });
        return;
      }
    }
    push({ role: "assistant", content: "I've taken several steps without finishing. Tell me how you'd like to continue." });
    emit("done", { awaiting: false });
  } catch (err) {
    if (err?.name === "AbortError") return;
    emit("error", {
      message: err?.message || String(err),
      code: err instanceof AssistantLlmError ? err.code : "ERROR",
    });
  } finally {
    try {
      saveThread(profileId, [...incoming, ...appended]);
    } catch {
      /* persistence is best effort */
    }
  }
}
