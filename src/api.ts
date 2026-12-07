export type PortalEntry = {
  name: string;
  careers_url?: string;
  api?: string;
  provider?: string;
  enabled?: boolean;
  max_pages?: number;
  channel?: string;
  since_days?: number;
  notes?: string;
  [key: string]: unknown;
};

export type PortalCounts = {
  total: number;
  enabled: number;
  disabled: number;
};

export type TitleFilter = {
  positive?: string[];
  negative?: string[];
  seniority_boost?: string[];
};

export type LocationFilter = {
  allow?: string[];
  block?: string[];
  always_allow?: string[];
  [key: string]: unknown;
};

export type SalaryFilter = {
  min?: number;
  max?: number;
  currency?: string;
};

export type PortalsResponse = {
  tracked_companies: PortalEntry[];
  job_boards: PortalEntry[];
  search_queries?: unknown[];
  title_filter?: TitleFilter | null;
  location_filter?: LocationFilter | null;
  salary_filter?: SalaryFilter | null;
  max_posting_age_days?: number | null;
  counts?: {
    tracked_companies: PortalCounts;
    job_boards: PortalCounts;
  };
  bulk_changed?: number;
  import?: {
    seedPath: string;
    filtersPath: string | null;
    backup: string | null;
    dataRoot: string;
  };
};

export type InboxJob = {
  line: number;
  done: boolean;
  url: string;
  company: string;
  role: string;
  location?: string;
  compensation?: string;
  postedAt?: string;
  note?: string;
};

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || res.statusText || "Request failed");
  return data as T;
}

export const api = {
  health: () =>
    json<{
      ok: boolean;
      codeRoot: string;
      dataRoot: string;
      portals: string;
      pipeline: string;
      db?: string;
      database?: {
        path: string;
        schemaVersion: number;
        migrated: boolean;
        inboxClearedAt?: string | null;
      };
    }>("/api/health"),
  portals: () => json<PortalsResponse>("/api/portals"),
  importPortals: (body: Record<string, unknown> = {}) =>
    json<PortalsResponse>("/api/portals/import", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  upsertPortal: (body: {
    kind?: "tracked_companies" | "job_boards";
    entry: PortalEntry;
    index?: number;
  }) =>
    json<PortalsResponse>("/api/portals", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  setEnabled: (body: {
    kind?: "tracked_companies" | "job_boards";
    index: number;
    enabled: boolean;
  }) =>
    json<PortalsResponse>("/api/portals/enabled", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  bulkSetEnabled: (body: {
    kind?: "tracked_companies" | "job_boards";
    enabled: boolean;
    query?: string;
    indexes?: number[];
  }) =>
    json<PortalsResponse>("/api/portals/bulk-enabled", {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deletePortal: (body: {
    kind?: "tracked_companies" | "job_boards";
    index: number;
  }) =>
    json<PortalsResponse>("/api/portals", {
      method: "DELETE",
      body: JSON.stringify(body),
    }),
  updateFilters: (body: {
    title_filter?: TitleFilter | null;
    location_filter?: LocationFilter | null;
    salary_filter?: SalaryFilter | null;
    max_posting_age_days?: number | null;
  }) =>
    json<PortalsResponse>("/api/portals/filters", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  inbox: (includeDone = false) =>
    json<{ jobs: InboxJob[] }>(
      `/api/inbox${includeDone ? "?includeDone=1" : ""}`,
    ),
  updateInbox: (body: { url: string; action: "done" | "remove" | "clear" }) =>
    json<{ ok: boolean }>("/api/inbox", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  clearInbox: () =>
    json<{ ok: boolean }>("/api/inbox", {
      method: "DELETE",
    }),
  scanHistory: (limit = 10) =>
    json<{ runs: Record<string, unknown>[]; path: string }>(
      `/api/scan/history?limit=${limit}`,
    ),
};

export type ScanLogEvent =
  | { type: "status"; phase: string }
  | { type: "log"; stream: "stdout" | "stderr"; line: string }
  | {
      type: "done";
      exitCode: number;
      receipt: Record<string, unknown> | null;
    }
  | { type: "error"; message: string };

export type ScanRequest = {
  dryRun?: boolean;
  company?: string;
  since?: number | string;
  verify?: boolean;
  postedAfter?: string;
  postedBefore?: string;
  headedFallback?: boolean;
  throttle?: boolean | number | string;
  includeBlacklisted?: boolean;
  rediscover404?: boolean;
  quiet?: boolean;
};

/** Parse one SSE event block (`event:` / `data:` lines) into a scan log event. */
export function parseScanSseChunk(part: string): ScanLogEvent | null {
  const lines = part.split("\n");
  let event = "message";
  let data = "";
  for (const line of lines) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    if (line.startsWith("data:")) data += line.slice(5).trim();
  }
  if (!data) return null;
  try {
    const parsed = JSON.parse(data);
    if (event === "status") return { type: "status", phase: parsed.phase };
    if (event === "log")
      return { type: "log", stream: parsed.stream, line: parsed.line };
    if (event === "done")
      return {
        type: "done",
        exitCode: parsed.exitCode,
        receipt: parsed.receipt,
      };
    if (event === "error") return { type: "error", message: parsed.message };
  } catch {
    /* ignore malformed SSE chunk */
  }
  return null;
}

export async function runScanStream(
  body: ScanRequest,
  onEvent: (ev: ScanLogEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch("/api/scan", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || "Scan failed to start");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop() || "";
    for (const part of parts) {
      const ev = parseScanSseChunk(part);
      if (ev) onEvent(ev);
    }
  }
}
