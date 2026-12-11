/**
 * Minimal streaming client for OpenAI-compatible `/chat/completions` with
 * tool calling. Uses the AI settings already stored for job evaluation
 * (provider, model, baseUrl, key). The key never leaves the bridge.
 */

export class AssistantLlmError extends Error {
  /** @param {string} message @param {string} [code] @param {number} [status] */
  constructor(message, code = "LLM_ERROR", status = 502) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** Throws a friendly error when chat can't run with the current settings. */
export function assertChatReady(settings) {
  const provider = settings?.provider || "chatgpt";
  if (provider !== "chatgpt") {
    throw new AssistantLlmError(
      "The assistant needs an API provider. Open Settings → AI and choose the ChatGPT API (the Codex CLI can't be used for chat).",
      "LLM_PROVIDER",
      400,
    );
  }
  if (!settings?.apiKey && !process.env.OPENAI_API_KEY) {
    throw new AssistantLlmError(
      "Add an API key in Settings → AI to use the assistant.",
      "LLM_NO_KEY",
      400,
    );
  }
}

function endpoint(settings) {
  const base = String(settings?.baseUrl || process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  return `${base}/chat/completions`;
}

/** Parse one SSE `data:` payload from a chat-completions stream. */
export function applyStreamChunk(state, chunk) {
  const choice = chunk?.choices?.[0];
  if (!choice) return;
  const delta = choice.delta || {};
  if (typeof delta.content === "string" && delta.content) {
    state.content += delta.content;
    state.onText?.(delta.content);
  }
  for (const tc of delta.tool_calls || []) {
    const i = Number.isInteger(tc.index) ? tc.index : state.calls.length;
    const cur = (state.calls[i] ||= { id: "", name: "", arguments: "" });
    if (tc.id) cur.id = tc.id;
    if (tc.function?.name) cur.name += tc.function.name;
    if (tc.function?.arguments) cur.arguments += tc.function.arguments;
  }
  if (choice.finish_reason) state.finishReason = choice.finish_reason;
}

/**
 * Stream one model response.
 * @param {{
 *   settings: Record<string, any>,
 *   messages: any[],
 *   tools?: any[],
 *   signal?: AbortSignal,
 *   onText?: (text: string) => void,
 *   fetchImpl?: typeof fetch,
 * }} p
 * @returns {Promise<{ content: string, toolCalls: Array<{ id: string, name: string, arguments: string }>, finishReason: string | null }>}
 */
export async function streamChat({ settings, messages, tools, signal, onText, fetchImpl = fetch }) {
  assertChatReady(settings);
  const key = settings.apiKey || process.env.OPENAI_API_KEY || "";
  const body = {
    model: settings.model || "gpt-4.1-mini",
    messages,
    stream: true,
  };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }

  let res;
  try {
    res = await fetchImpl(endpoint(settings), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new AssistantLlmError(`Couldn't reach the AI provider: ${err?.message || err}`, "LLM_NETWORK");
  }

  if (!res.ok) {
    let detail = "";
    try {
      const j = await res.json();
      detail = j?.error?.message || JSON.stringify(j).slice(0, 300);
    } catch {
      /* ignore */
    }
    const code = res.status === 401 ? "LLM_AUTH" : "LLM_ERROR";
    throw new AssistantLlmError(
      res.status === 401
        ? "The AI provider rejected your API key. Check Settings → AI."
        : `AI provider error (${res.status})${detail ? `: ${detail}` : ""}`,
      code,
    );
  }
  if (!res.body) throw new AssistantLlmError("The AI provider sent an empty response.");

  const state = { content: "", calls: [], finishReason: null, onText };
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const flush = (part) => {
    for (const line of part.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        applyStreamChunk(state, JSON.parse(data));
      } catch {
        /* ignore malformed chunk */
      }
    }
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\n\n/);
    buffer = parts.pop() ?? "";
    for (const part of parts) flush(part);
  }
  buffer += decoder.decode();
  if (buffer.trim()) flush(buffer);

  return {
    content: state.content,
    toolCalls: state.calls.filter((c) => c && c.name),
    finishReason: state.finishReason,
  };
}
