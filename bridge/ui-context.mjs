/**
 * Live UI context + command bus for the MCP server (and any other clients).
 *
 * The React app PUTs context on route/apply changes; MCP reads it and POSTs
 * commands. The UI subscribes to an SSE stream, runs navigate/apply tools, and
 * posts results back.
 */

import { randomUUID } from "node:crypto";

const UI_STALE_MS = 5_000;
const DEFAULT_WAIT_MS = 30_000;
const MAX_WAIT_MS = 60_000;

/** @typedef {{
 *   route?: unknown,
 *   hash?: string,
 *   apply?: Record<string, unknown> | null,
 *   editing?: Record<string, unknown> | null,
 *   updatedAt?: number,
 * }} UiContextPayload */

/** @type {UiContextPayload} */
let context = {
  route: null,
  hash: "",
  apply: { active: false },
  editing: null,
  updatedAt: 0,
};

/** @type {Set<(event: string, data: unknown) => void>} */
const commandListeners = new Set();

/**
 * @typedef {{
 *   id: string,
 *   name: string,
 *   arguments: Record<string, unknown>,
 *   createdAt: number,
 *   delivered: boolean,
 *   done: boolean,
 *   ok?: boolean,
 *   result?: unknown,
 *   error?: string,
 *   resolve?: (value: unknown) => void,
 * }} UiCommand
 */

/** @type {Map<string, UiCommand>} */
const commands = new Map();

const COMMAND_NAMES = new Set([
  "navigate",
  "apply_get_fields",
  "apply_fill_fields",
  "apply_focus_field",
  "apply_attach_cv",
  "apply_autofill_profile",
  "apply_plan_answers",
]);

export function allowedCommandNames() {
  return [...COMMAND_NAMES];
}

function broadcast(event, data) {
  for (const write of commandListeners) {
    try {
      write(event, data);
    } catch {
      /* listener gone */
    }
  }
}

function pruneOldCommands() {
  const cutoff = Date.now() - 5 * 60_000;
  for (const [id, cmd] of commands) {
    if (cmd.done && cmd.createdAt < cutoff) commands.delete(id);
  }
}

/** @param {UiContextPayload} payload */
export function putUiContext(payload) {
  const now = Date.now();
  context = {
    route: payload?.route ?? context.route,
    hash: typeof payload?.hash === "string" ? payload.hash : context.hash,
    apply:
      payload?.apply && typeof payload.apply === "object"
        ? payload.apply
        : payload?.apply === null
          ? { active: false }
          : context.apply,
    editing: payload?.editing !== undefined ? payload.editing : context.editing,
    updatedAt: now,
  };
  return getUiContext();
}

export function getUiContext() {
  const age = context.updatedAt ? Date.now() - context.updatedAt : null;
  return {
    ...context,
    uiConnected: Boolean(context.updatedAt && age != null && age <= UI_STALE_MS),
    ageMs: age,
  };
}

/**
 * @param {{ name: string, arguments?: Record<string, unknown> }} input
 * @returns {UiCommand}
 */
export function enqueueCommand(input) {
  const name = String(input?.name || "").trim();
  if (!COMMAND_NAMES.has(name)) {
    const err = new Error(
      `Unknown UI command "${name}". Allowed: ${[...COMMAND_NAMES].join(", ")}`,
    );
    err.status = 400;
    err.code = "UI_COMMAND_UNKNOWN";
    throw err;
  }
  pruneOldCommands();
  const id = randomUUID();
  /** @type {UiCommand} */
  const cmd = {
    id,
    name,
    arguments: input.arguments && typeof input.arguments === "object" ? input.arguments : {},
    createdAt: Date.now(),
    delivered: false,
    done: false,
  };
  commands.set(id, cmd);
  broadcast("command", { id: cmd.id, name: cmd.name, arguments: cmd.arguments });
  cmd.delivered = commandListeners.size > 0;
  return cmd;
}

/**
 * @param {string} id
 * @param {number} [waitMs]
 */
export function waitForCommandResult(id, waitMs = DEFAULT_WAIT_MS) {
  const cmd = commands.get(id);
  if (!cmd) {
    const err = new Error("Unknown command id");
    err.status = 404;
    err.code = "UI_COMMAND_NOT_FOUND";
    throw err;
  }
  if (cmd.done) {
    return Promise.resolve(publicCommand(cmd));
  }

  const ctx = getUiContext();
  if (!ctx.uiConnected && commandListeners.size === 0) {
    cmd.done = true;
    cmd.ok = false;
    cmd.error =
      "Project X UI is not connected. Open the app so it can sync context and run commands.";
    return Promise.resolve(publicCommand(cmd));
  }

  const ms = Math.min(Math.max(Number(waitMs) || DEFAULT_WAIT_MS, 0), MAX_WAIT_MS);
  if (ms <= 0) return Promise.resolve(publicCommand(cmd));

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (cmd.done) return;
      cmd.done = true;
      cmd.ok = false;
      cmd.error = `Timed out waiting for UI to run "${cmd.name}" (${ms}ms). Is Project X open?`;
      cmd.resolve = undefined;
      resolve(publicCommand(cmd));
    }, ms);

    cmd.resolve = (value) => {
      clearTimeout(timer);
      resolve(value);
    };
  });
}

/**
 * @param {string} id
 * @param {{ ok?: boolean, result?: unknown, error?: string }} body
 */
export function completeCommand(id, body) {
  const cmd = commands.get(id);
  if (!cmd) {
    const err = new Error("Unknown command id");
    err.status = 404;
    err.code = "UI_COMMAND_NOT_FOUND";
    throw err;
  }
  if (cmd.done) return publicCommand(cmd);

  const ok = body?.ok !== false && !body?.error;
  cmd.done = true;
  cmd.ok = ok;
  if (ok) {
    cmd.result = body?.result ?? null;
    cmd.error = undefined;
  } else {
    cmd.error = String(body?.error || "Command failed");
    cmd.result = body?.result;
  }
  const out = publicCommand(cmd);
  if (cmd.resolve) {
    cmd.resolve(out);
    cmd.resolve = undefined;
  }
  return out;
}

export function getCommand(id) {
  const cmd = commands.get(id);
  if (!cmd) return null;
  return publicCommand(cmd);
}

function publicCommand(cmd) {
  return {
    id: cmd.id,
    name: cmd.name,
    arguments: cmd.arguments,
    createdAt: cmd.createdAt,
    delivered: cmd.delivered,
    done: cmd.done,
    ok: cmd.ok,
    result: cmd.result,
    error: cmd.error,
  };
}

/** Pending (not done) commands for a newly connected UI. */
export function pendingCommands() {
  return [...commands.values()]
    .filter((c) => !c.done)
    .map((c) => {
      c.delivered = true;
      return { id: c.id, name: c.name, arguments: c.arguments };
    });
}

/**
 * Subscribe an SSE writer. Returns an unsubscribe function.
 * @param {(event: string, data: unknown) => void} writeEvent
 */
export function subscribeCommands(writeEvent) {
  commandListeners.add(writeEvent);
  writeEvent("hello", { ok: true, pending: pendingCommands().length });
  for (const cmd of pendingCommands()) {
    writeEvent("command", cmd);
  }
  return () => {
    commandListeners.delete(writeEvent);
  };
}

/** Test helper: wipe in-memory state. */
export function resetUiContextForTests() {
  context = {
    route: null,
    hash: "",
    apply: { active: false },
    editing: null,
    updatedAt: 0,
  };
  for (const cmd of commands.values()) {
    if (cmd.resolve) {
      cmd.done = true;
      cmd.ok = false;
      cmd.error = "reset";
      cmd.resolve(publicCommand(cmd));
    }
  }
  commands.clear();
  commandListeners.clear();
}
