import type { ScanRequest } from "../api";

export const SCAN_TYPE_OPTIONS = [
  { id: "portals", label: "Portals (ATS boards)" },
  { id: "ats-full", label: "Reverse ATS discovery" },
  { id: "hn", label: "Hacker News Who's Hiring" },
  { id: "dayforce", label: "Dayforce (US tenants)" },
  { id: "freehire", label: "freehire.me catalogue" },
] as const;

export const FREEHIRE_SORT_OPTIONS = [
  { id: "", label: "Default (relevance / newest)" },
  { id: "posted_at", label: "Posted date" },
  { id: "created_at", label: "Catalogue date" },
  { id: "view_count", label: "View count" },
  { id: "salary_min", label: "Minimum salary" },
  { id: "salary_max", label: "Maximum salary" },
] as const;

export const FREEHIRE_ORDER_OPTIONS = [
  { id: "desc", label: "Descending" },
  { id: "asc", label: "Ascending" },
] as const;

export const FREEHIRE_Q_FIELDS_OPTIONS = [
  { id: "", label: "Title, company, description, location" },
  { id: "title", label: "Title only" },
] as const;

export const SINCE_MAX_DAYS = 90;
export const DEPTH_MIN = 10;
export const DEPTH_MAX = 500;
export const DEFAULT_SINCE_DAYS = 14;
export const DEFAULT_SCAN_DEPTH = 150;
export const FREEHIRE_OFFSET_MAX = 9900;

export type ScanParamsState = {
  scanType: string;
  sinceDays: number;
  scanDepth: number;
  liveness: boolean;
  shuffle: boolean;
  seedYc: boolean;
  seedA16z: boolean;
  freehireQ: string;
  freehireQFields: string;
  freehireCategory: string;
  freehireSkills: string;
  freehireCountries: string;
  freehireRegions: string;
  freehireCities: string;
  freehireWorkMode: string;
  freehireSeniority: string;
  freehireEmploymentType: string;
  freehireSort: string;
  freehireOrder: string;
  freehireOffset: number;
  freehireHideSeen: boolean;
  freehireSalaryMin: string;
  freehireSalaryMax: string;
  freehireSalaryCurrency: string;
};

function asText(value: unknown): string {
  return value == null ? "" : String(value).trim();
}

function asFlag(value: unknown): boolean {
  return value === true || value === "true" || value === 1 || value === "1";
}

function asSalary(value: unknown): string {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(Math.floor(n));
}

function asOffset(value: unknown): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : 0;
  if (!Number.isFinite(n)) return 0;
  return Math.min(FREEHIRE_OFFSET_MAX, Math.max(0, Math.floor(n)));
}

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
    freehireQFields: "",
    freehireCategory: "",
    freehireSkills: "",
    freehireCountries: "",
    freehireRegions: "",
    freehireCities: "",
    freehireWorkMode: "",
    freehireSeniority: "",
    freehireEmploymentType: "",
    freehireSort: "",
    freehireOrder: "desc",
    freehireOffset: 0,
    freehireHideSeen: false,
    freehireSalaryMin: "",
    freehireSalaryMax: "",
    freehireSalaryCurrency: "USD",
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
          q_fields: state.freehireQFields || undefined,
          category: state.freehireCategory || undefined,
          skills: state.freehireSkills || undefined,
          countries: state.freehireCountries || undefined,
          regions: state.freehireRegions || undefined,
          cities: state.freehireCities || undefined,
          work_mode: state.freehireWorkMode || undefined,
          seniority: state.freehireSeniority || undefined,
          employment_type: state.freehireEmploymentType || undefined,
          sort: state.freehireSort || undefined,
          order: state.freehireSort ? state.freehireOrder || "desc" : undefined,
          offset: state.freehireOffset > 0 ? state.freehireOffset : undefined,
          hide_seen: state.freehireHideSeen || undefined,
          salary_min: state.freehireSalaryMin
            ? Number(state.freehireSalaryMin)
            : undefined,
          salary_max: state.freehireSalaryMax
            ? Number(state.freehireSalaryMax)
            : undefined,
          salary_currency:
            state.freehireSalaryMin || state.freehireSalaryMax
              ? state.freehireSalaryCurrency || "USD"
              : undefined,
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
  if (state.scanType === "freehire") {
    // Keep explicit blanks so a saved schedule does not fall back to Settings defaults.
    options.q = state.freehireQ;
    options.countries = state.freehireCountries;
    options.work_mode = state.freehireWorkMode;
    options.seniority = state.freehireSeniority;
  }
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
  const sort = asText(opts.sort);
  const order = asText(opts.order).toLowerCase();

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
    freehireQ: asText(opts.q),
    freehireQFields: asText(opts.q_fields ?? opts.qFields),
    freehireCategory: asText(opts.category),
    freehireSkills: asText(opts.skills),
    freehireCountries: asText(opts.countries),
    freehireRegions: asText(opts.regions),
    freehireCities: asText(opts.cities),
    freehireWorkMode: asText(opts.work_mode ?? opts.workMode),
    freehireSeniority: asText(opts.seniority),
    freehireEmploymentType: asText(opts.employment_type ?? opts.employmentType),
    freehireSort: FREEHIRE_SORT_OPTIONS.some((o) => o.id === sort) ? sort : "",
    freehireOrder: order === "asc" ? "asc" : "desc",
    freehireOffset: asOffset(opts.offset),
    freehireHideSeen: asFlag(opts.hide_seen ?? opts.hideSeen),
    freehireSalaryMin: asSalary(opts.salary_min ?? opts.salaryMin),
    freehireSalaryMax: asSalary(opts.salary_max ?? opts.salaryMax),
    freehireSalaryCurrency: asText(opts.salary_currency ?? opts.salaryCurrency) || "USD",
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
    if (state.freehireCategory) parts.push(state.freehireCategory);
    if (state.freehireCountries) parts.push(state.freehireCountries);
    if (state.freehireWorkMode) parts.push(state.freehireWorkMode);
    if (state.freehireSort) parts.push(`sort:${state.freehireSort}`);
    if (state.freehireSalaryMin || state.freehireSalaryMax) {
      const currency = state.freehireSalaryCurrency || "USD";
      parts.push(
        `${currency} ${state.freehireSalaryMin || "0"}-${state.freehireSalaryMax || "∞"}`,
      );
    }
    if (state.freehireHideSeen) parts.push("hide seen");
    if (state.freehireOffset) parts.push(`offset ${state.freehireOffset}`);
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
