import { BridgeError } from "./client.mjs";

/** Standard MCP tool text result from a JSON-able value. */
export function ok(data) {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
  };
}

export function fail(err) {
  const message =
    err instanceof BridgeError
      ? err.message
      : err instanceof Error
        ? err.message
        : String(err);
  const payload = {
    error: message,
    ...(err?.code ? { code: err.code } : {}),
    ...(err?.status ? { status: err.status } : {}),
    ...(err?.body && typeof err.body === "object" ? { details: err.body } : {}),
  };
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    isError: true,
  };
}

/** Wrap an async tool handler so bridge errors become isError results. */
export function tool(fn) {
  return async (args, extra) => {
    try {
      const data = await fn(args ?? {}, extra);
      return ok(data);
    } catch (err) {
      return fail(err);
    }
  };
}

export function requireConfirm(args, action) {
  if (args?.confirm !== true) {
    const err = new Error(
      `Refusing to ${action} without confirm: true. Re-call with confirm: true after the user agrees.`,
    );
    err.code = "CONFIRM_REQUIRED";
    throw err;
  }
}
