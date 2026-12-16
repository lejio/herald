import type { ScanRequest } from "../api";

export const SCAN_TYPE_OPTIONS = [
  { id: "portals", label: "Portals (ATS boards)" },
  { id: "ats-full", label: "Reverse ATS discovery" },
  { id: "hn", label: "Hacker News Who's Hiring" },
  { id: "dayforce", label: "Dayforce (US tenants)" },
  { id: "freehire", label: "freehire.me catalogue" },
] as const;

export const SINCE_MAX_DAYS = 90;
export const DEPTH_MIN = 10;
export const DEPTH_MAX = 500;
export const DEFAULT_SINCE_DAYS = 14;
export const DEFAULT_SCAN_DEPTH = 150;

export type ScanParamsState = {
  scanType: string;
  sinceDays: number;
  scanDepth: number;
  liveness: boolean;
  shuffle: boolean;
  seedYc: boolean;
  seedA16z: boolean;
  freehireQ: string;
  freehireCountries: string;
  freehireWorkMode: string;
  freehireSeniority: string;
};

export function defaultScanParams(scanType = "portals"): ScanParamsState {
  return {
    scanType,
    sinceDays: DEFAULT_SINCE_DAYS,
    scanDepth: DEFAULT_SCAN_DEPTH,
    liveness: false,
    shuffle: true,
    seedYc: false,
    seedA16z: false,
    freehireQ: "",
    freehireCountries: "",
    freehireWorkMode: "",
    freehireSeniority: "",
  };
}

export function buildScanRequest(state: ScanParamsState): ScanRequest {
  const isAtsFull = state.scanType === "ats-full";
  const isPortals = state.scanType === "portals";
  const isFreehire = state.scanType === "freehire";
  const seeds = [
    state.seedYc ? "yc" : null,
    state.seedA16z ? "a16z" : null,
  ].filter(Boolean) as string[];

  return {
    scanType: state.scanType,
    since: state.sinceDays,
    limit: isAtsFull
      ? state.scanDepth
      : isFreehire
        ? Math.min(100, Math.max(1, state.scanDepth))
        : undefined,
    shuffle: isAtsFull ? state.shuffle : undefined,
    seeds: isAtsFull && seeds.length ? seeds : undefined,
    liveness: isAtsFull ? state.liveness : undefined,
    verify: isPortals ? state.liveness : undefined,
    ...(isFreehire
      ? {
          q: state.freehireQ || undefined,
          countries: state.freehireCountries || undefined,
          work_mode: state.freehireWorkMode || undefined,
          seniority: state.freehireSeniority || undefined,
          posted_within_days: state.sinceDays,
        }
      : {}),
  };
}

/** Persistable schedule options (ScanRequest without dryRun / top-level scanType). */
export function scanOptionsFromState(
  state: ScanParamsState,
): Record<string, unknown> {
  const request = buildScanRequest(state);
  const { scanType: _scanType, dryRun: _dryRun, ...options } = request;
  return options;
}

export function scanParamsFromOptions(
  scanType: string,
  options: Record<string, unknown> | null | undefined,
): ScanParamsState {
  const opts = options && typeof options === "object" ? options : {};
  const sinceRaw = scanType === "freehire" ? opts.posted_within_days ?? opts.since : opts.since;
  const sinceDays =
    typeof sinceRaw === "number"
      ? sinceRaw
      : typeof sinceRaw === "string" && sinceRaw.trim()
        ? Number(sinceRaw)
        : DEFAULT_SINCE_DAYS;
  const limitRaw = opts.limit;
  const scanDepth =
    typeof limitRaw === "number"
      ? limitRaw
      : typeof limitRaw === "string" && limitRaw.trim()
        ? Number(limitRaw)
        : DEFAULT_SCAN_DEPTH;
  const seeds = Array.isArray(opts.seeds)
    ? opts.seeds.map((s) => String(s).toLowerCase())
    : [];

  return {
    scanType: scanType || "portals",
    sinceDays: Number.isFinite(sinceDays)
      ? Math.min(SINCE_MAX_DAYS, Math.max(1, Math.floor(sinceDays)))
      : DEFAULT_SINCE_DAYS,
    scanDepth: Number.isFinite(scanDepth)
      ? Math.min(DEPTH_MAX, Math.max(DEPTH_MIN, Math.floor(scanDepth)))
      : DEFAULT_SCAN_DEPTH,
    liveness: Boolean(opts.liveness || opts.verify),
    shuffle: opts.shuffle !== false,
    seedYc: seeds.includes("yc"),
    seedA16z: seeds.includes("a16z"),
    freehireQ: opts.q != null ? String(opts.q) : "",
    freehireCountries: opts.countries != null ? String(opts.countries) : "",
    freehireWorkMode:
      opts.work_mode != null
        ? String(opts.work_mode)
        : opts.workMode != null
          ? String(opts.workMode)
          : "",
    freehireSeniority: opts.seniority != null ? String(opts.seniority) : "",
  };
}

export function scanTypeLabel(scanType: string): string {
  return (
    SCAN_TYPE_OPTIONS.find((o) => o.id === scanType)?.label || scanType || "—"
  );
}

export function summarizeScanOptions(
  scanType: string,
  options: Record<string, unknown> | null | undefined,
): string {
  const state = scanParamsFromOptions(scanType, options);
  const parts = [`${state.sinceDays}d`];
  if (scanType === "freehire") {
    parts.push(`limit ${Math.min(100, state.scanDepth)}`);
    if (state.freehireQ) parts.push(`q:${state.freehireQ}`);
    if (state.freehireCountries) parts.push(state.freehireCountries);
    if (state.freehireWorkMode) parts.push(state.freehireWorkMode);
  }
  if (scanType === "ats-full") {
    parts.push(`depth ${state.scanDepth}`);
    if (state.shuffle) parts.push("shuffle");
    const seeds: string[] = [];
    if (state.seedYc) seeds.push("yc");
    if (state.seedA16z) seeds.push("a16z");
    if (seeds.length) parts.push(`seeds ${seeds.join("+")}`);
    if (state.liveness) parts.push("liveness");
  } else if (scanType === "portals" && state.liveness) {
    parts.push("verify");
  }
  return parts.join(" · ");
}
