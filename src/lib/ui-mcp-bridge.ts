/**
 * Keeps the bridge informed of the live UI (route + apply fields) and runs
 * MCP-enqueued commands through the same client-tool path as the assistant.
 */

import { apiUrl } from "@/api";
import { routeToHash, type AppRoute } from "@/lib/routing";
import {
  runClientTool,
  summarizeFields,
  type ApplyBridge,
} from "@/lib/assistant-tools";

const HEARTBEAT_MS = 1_500;

export type ApplyMcpSnapshot = {
  active: true;
  jobId: number | null;
  sid?: string | null;
  driver?: "bridge" | "embedded";
  currentFieldIndex: number | null;
  currentFieldKey?: string | null;
  drafts?: Record<string, string>;
  fields?: ReturnType<typeof summarizeFields>;
  fieldCount?: number;
};

type ApplySnapshotGetter = () => ApplyMcpSnapshot | null;

let applySnapshotGet: ApplySnapshotGetter | null = null;
let applyBridgeGet: (() => ApplyBridge | null) | null = null;

/** Register richer apply context for MCP (focus index, drafts, field summary). */
export function registerApplyMcpSnapshot(get: ApplySnapshotGetter): () => void {
  applySnapshotGet = get;
  return () => {
    if (applySnapshotGet === get) applySnapshotGet = null;
  };
}

/** Register the ApplyBridge used to execute apply_* MCP commands. */
export function registerApplyMcpBridge(get: () => ApplyBridge | null): () => void {
  applyBridgeGet = get;
  return () => {
    if (applyBridgeGet === get) applyBridgeGet = null;
  };
}

function buildApplyPayload(): Record<string, unknown> {
  const snap = applySnapshotGet?.() ?? null;
  if (snap?.active) return snap;
  const bridge = applyBridgeGet?.() ?? null;
  if (bridge) {
    const fields = bridge.fields();
    return {
      active: true,
      jobId: bridge.jobId,
      fieldCount: fields.length,
      fields: summarizeFields(fields),
    };
  }
  return { active: false };
}

async function putContext(route: AppRoute) {
  const body = {
    route,
    hash: routeToHash(route),
    apply: buildApplyPayload(),
  };
  try {
    await fetch(apiUrl("/api/ui/context"), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    /* bridge may be restarting */
  }
}

async function reportCommandResult(
  id: string,
  payload: { ok?: boolean; result?: unknown; error?: string },
) {
  try {
    await fetch(apiUrl(`/api/ui/command/${id}/result`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    /* ignore */
  }
}

function parseSseBlock(part: string): { event: string; data: unknown } | null {
  let event = "message";
  let data = "";
  for (const line of part.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!data) return null;
  try {
    return { event, data: JSON.parse(data) };
  } catch {
    return null;
  }
}

export type UiMcpBridgeHandles = {
  stop: () => void;
  /** Force an immediate context push (e.g. after apply field focus). */
  pushNow: () => void;
};

/**
 * Start heartbeat context sync + command SSE listener.
 * Call once from App while the main shell is mounted.
 */
export function startUiMcpBridge(opts: {
  getRoute: () => AppRoute;
  go: (route: AppRoute) => void;
}): UiMcpBridgeHandles {
  let stopped = false;
  const abort = new AbortController();

  const pushNow = () => {
    if (stopped) return;
    void putContext(opts.getRoute());
  };

  pushNow();
  const heartbeat = window.setInterval(pushNow, HEARTBEAT_MS);

  const runCommand = async (cmd: {
    id: string;
    name: string;
    arguments?: Record<string, unknown>;
  }) => {
    const result = await runClientTool(cmd.name, cmd.arguments ?? {}, {
      go: opts.go,
      apply: applyBridgeGet?.() ?? null,
    });
    if (result && typeof result === "object" && "error" in result && result.error) {
      await reportCommandResult(cmd.id, { ok: false, error: String(result.error), result });
    } else {
      await reportCommandResult(cmd.id, { ok: true, result });
    }
    pushNow();
  };

  const listen = async () => {
    while (!stopped) {
      try {
        const res = await fetch(apiUrl("/api/ui/commands/stream"), {
          signal: abort.signal,
        });
        if (!res.ok || !res.body) {
          await new Promise((r) => setTimeout(r, 2_000));
          continue;
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done || stopped) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() || "";
          for (const part of parts) {
            const ev = parseSseBlock(part);
            if (!ev || ev.event !== "command") continue;
            const data = ev.data as {
              id?: string;
              name?: string;
              arguments?: Record<string, unknown>;
            };
            if (!data?.id || !data?.name) continue;
            void runCommand({
              id: data.id,
              name: data.name,
              arguments: data.arguments,
            });
          }
        }
      } catch (err) {
        if (stopped || (err instanceof DOMException && err.name === "AbortError")) return;
        await new Promise((r) => setTimeout(r, 2_000));
      }
    }
  };

  void listen();

  return {
    stop: () => {
      stopped = true;
      abort.abort();
      window.clearInterval(heartbeat);
    },
    pushNow,
  };
}
