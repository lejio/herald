/**
 * Thin HTTP/SSE client for the Herald bridge (127.0.0.1:1470).
 */

const DEFAULT_BASE = "http://127.0.0.1:1470";

export function bridgeBase() {
  return (
    process.env.HERALD_BRIDGE_URL ||
    process.env.PROJECT_X_BRIDGE_URL ||
    DEFAULT_BASE
  ).replace(/\/$/, "");
}

export class BridgeError extends Error {
  constructor(message, { status, code, body } = {}) {
    super(message);
    this.name = "BridgeError";
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

/**
 * @param {string} path
 * @param {{ method?: string, body?: unknown, query?: Record<string, string|number|boolean|undefined|null>, signal?: AbortSignal }} [opts]
 */
export async function bridgeFetch(path, opts = {}) {
  const url = new URL(path.startsWith("http") ? path : `${bridgeBase()}${path}`);
  if (opts.query) {
    for (const [k, v] of Object.entries(opts.query)) {
      if (v === undefined || v === null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }
  const init = {
    method: opts.method || (opts.body !== undefined ? "POST" : "GET"),
    headers: { Accept: "application/json" },
    signal: opts.signal,
  };
  if (opts.body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body);
  }
  let res;
  try {
    res = await fetch(url, init);
  } catch (err) {
    throw new BridgeError(
      `Bridge unreachable at ${bridgeBase()}. Start it with \`npm run bridge\` or \`npm start\`. (${err?.message || err})`,
      { status: 0, code: "BRIDGE_UNREACHABLE" },
    );
  }
  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }
  if (!res.ok) {
    throw new BridgeError(data.error || res.statusText || `HTTP ${res.status}`, {
      status: res.status,
      code: data.code,
      body: data,
    });
  }
  return data;
}

/**
 * Consume an SSE response until done/error or the stream ends.
 * @param {string} path
 * @param {{ method?: string, body?: unknown, signal?: AbortSignal, onEvent?: (event: string, data: any) => void }} opts
 * @returns {Promise<{ events: Array<{ event: string, data: any }>, last: any }>}
 */
export async function bridgeSse(path, opts = {}) {
  const url = `${bridgeBase()}${path}`;
  let res;
  try {
    res = await fetch(url, {
      method: opts.method || "POST",
      headers: {
        Accept: "text/event-stream",
        "Content-Type": "application/json",
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body ?? {}) : undefined,
      signal: opts.signal,
    });
  } catch (err) {
    throw new BridgeError(
      `Bridge unreachable at ${bridgeBase()}. Start it with \`npm run bridge\` or \`npm start\`. (${err?.message || err})`,
      { status: 0, code: "BRIDGE_UNREACHABLE" },
    );
  }
  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({}));
    throw new BridgeError(errBody.error || res.statusText || `HTTP ${res.status}`, {
      status: res.status,
      code: errBody.code,
      body: errBody,
    });
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events = [];
  let last = null;

  const handleBlock = (part) => {
    let event = "message";
    let data = "";
    for (const line of part.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      if (line.startsWith("data:")) data += line.slice(5).trim();
    }
    if (!data) return null;
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch {
      parsed = { raw: data };
    }
    const entry = { event, data: parsed };
    events.push(entry);
    last = entry;
    opts.onEvent?.(event, parsed);
    return entry;
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const entry = handleBlock(part);
      if (entry && (entry.event === "done" || entry.event === "error")) {
        // Drain isn't required; return on terminal events.
        try {
          reader.cancel();
        } catch {
          /* ignore */
        }
        return { events, last };
      }
    }
  }
  if (buffer.trim()) handleBlock(buffer);
  return { events, last };
}

/** Enqueue a UI command and wait for the app to run it. */
export async function uiCommand(name, args = {}, waitMs = 30_000) {
  return bridgeFetch("/api/ui/command", {
    method: "POST",
    body: { name, arguments: args, waitMs },
  });
}
