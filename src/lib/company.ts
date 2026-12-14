import type {
  CompanyJob,
  CompanySummary,
  JobStatus,
  TrackingDefaults,
} from "@/api";

/* ------------------------------------------------------------------ */
/* Dates                                                               */
/* ------------------------------------------------------------------ */

const DAY_MS = 86_400_000;

/** Local calendar day as YYYY-MM-DD (avoids UTC off-by-one near midnight). */
export function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function formatShortDate(iso?: string | null, now = new Date()): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/** "Today", "Yesterday", "5d ago", "3w ago", "4mo ago", "2y ago". */
export function relativeDay(iso?: string | null, now = new Date()): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const days = Math.round(
    (startOfDay(now).getTime() - startOfDay(d).getTime()) / DAY_MS,
  );
  if (days <= 0) return days < 0 ? "Upcoming" : "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${days}d ago`;
  if (days < 60) return `${Math.floor(days / 7)}w ago`;
  if (days < 730) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

/* ------------------------------------------------------------------ */
/* Scores + statuses                                                   */
/* ------------------------------------------------------------------ */

export type ScoreTone = "high" | "mid" | "low" | "none";

export function scoreTone(score?: number | null): ScoreTone {
  if (typeof score !== "number" || Number.isNaN(score)) return "none";
  if (score >= 4) return "high";
  if (score >= 3) return "mid";
  return "low";
}

export function formatScore(score?: number | null): string {
  return typeof score === "number" && !Number.isNaN(score)
    ? score.toFixed(1)
    : "—";
}

/** Tailwind classes keyed to the app's status tokens. */
export const STATUS_STYLES: Record<
  JobStatus,
  { dot: string; badge: string; label: string }
> = {
  inbox: {
    dot: "bg-status-inbox",
    badge: "bg-status-inbox/12 text-status-inbox",
    label: "Open",
  },
  evaluate: {
    dot: "bg-status-evaluate",
    badge: "bg-status-evaluate/12 text-status-evaluate",
    label: "Evaluate",
  },
  ready: {
    dot: "bg-status-ready",
    badge: "bg-status-ready/12 text-status-ready",
    label: "Filtered",
  },
  applied: {
    dot: "bg-status-applied",
    badge: "bg-status-applied/12 text-status-applied",
    label: "Applied",
  },
  interview: {
    dot: "bg-status-interview",
    badge: "bg-status-interview/12 text-status-interview",
    label: "Interview",
  },
  rejected: {
    dot: "bg-status-rejected",
    badge: "bg-status-rejected/12 text-status-rejected",
    label: "Rejected",
  },
  accepted: {
    dot: "bg-status-accepted",
    badge: "bg-status-accepted/12 text-status-accepted",
    label: "Accepted",
  },
  skip: {
    dot: "bg-status-skip",
    badge: "bg-status-skip/15 text-muted-foreground",
    label: "Skipped",
  },
};

/* ------------------------------------------------------------------ */
/* Jobs                                                                */
/* ------------------------------------------------------------------ */

export type JobFilter = "open" | "applied" | "skipped" | "all";

const SUBMITTED: JobStatus[] = ["applied", "interview", "rejected", "accepted"];
const OPEN: JobStatus[] = ["inbox", "evaluate", "ready"];

export function jobMatchesFilter(job: CompanyJob, filter: JobFilter): boolean {
  const status = job.status ?? "inbox";
  switch (filter) {
    case "open":
      return OPEN.includes(status);
    case "applied":
      return SUBMITTED.includes(status);
    case "skipped":
      return status === "skip";
    default:
      return true;
  }
}

export function jobFilterCounts(jobs: CompanyJob[]): Record<JobFilter, number> {
  return {
    open: jobs.filter((j) => jobMatchesFilter(j, "open")).length,
    applied: jobs.filter((j) => jobMatchesFilter(j, "applied")).length,
    skipped: jobs.filter((j) => jobMatchesFilter(j, "skipped")).length,
    all: jobs.length,
  };
}

const STATUS_ORDER: Record<JobStatus, number> = {
  interview: 0,
  accepted: 1,
  applied: 2,
  ready: 3,
  evaluate: 4,
  inbox: 5,
  rejected: 6,
  skip: 7,
};

/** Live pipeline first, then best fit, then newest. */
export function sortJobs(jobs: CompanyJob[]): CompanyJob[] {
  return [...jobs].sort((a, b) => {
    const sa = STATUS_ORDER[a.status ?? "inbox"];
    const sb = STATUS_ORDER[b.status ?? "inbox"];
    if (sa !== sb) return sa - sb;
    const ca = a.score ?? -1;
    const cb = b.score ?? -1;
    if (ca !== cb) return cb - ca;
    return (b.id ?? 0) - (a.id ?? 0);
  });
}

export function searchJobs(jobs: CompanyJob[], query: string): CompanyJob[] {
  const q = query.trim().toLowerCase();
  if (!q) return jobs;
  return jobs.filter((j) =>
    [j.role, j.location, j.compensation]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(q),
  );
}

/* ------------------------------------------------------------------ */
/* Tracking                                                            */
/* ------------------------------------------------------------------ */

export function formatTracking(t: TrackingDefaults): string {
  const period =
    t.periodLimit != null
      ? `${t.periodLimit} per ${t.periodDays} days`
      : "no period cap";
  return `${t.lifetimeLimit} lifetime · ${period}`;
}

export type Usage = { used: number; limit: number; ratio: number };

export function trackingUsage(
  c: Pick<
    CompanySummary,
    "counts" | "lifetimeLimit" | "periodLimit" | "periodDays"
  >,
): { lifetime: Usage; period: (Usage & { days: number }) | null } {
  const ratio = (used: number, limit: number) =>
    limit > 0 ? Math.min(1, used / limit) : 1;
  return {
    lifetime: {
      used: c.counts.lifetimeApplied,
      limit: c.lifetimeLimit,
      ratio: ratio(c.counts.lifetimeApplied, c.lifetimeLimit),
    },
    period:
      c.periodLimit != null
        ? {
            used: c.counts.periodApplied,
            limit: c.periodLimit,
            days: c.periodDays,
            ratio: ratio(c.counts.periodApplied, c.periodLimit),
          }
        : null,
  };
}

export type TrackingFieldValues = {
  lifetimeLimit: string;
  periodLimit: string;
  periodDays: string;
};

export function toFieldValues(t: TrackingDefaults): TrackingFieldValues {
  return {
    lifetimeLimit: String(t.lifetimeLimit),
    periodLimit: t.periodLimit == null ? "" : String(t.periodLimit),
    periodDays: String(t.periodDays),
  };
}

function whole(raw: string, label: string, min: number, max: number) {
  const text = raw.trim();
  const n = Number(text);
  if (!text || !Number.isInteger(n) || n < min || n > max) {
    return { error: `${label} must be a whole number from ${min} to ${max}.` };
  }
  return { value: n };
}

export function parseTrackingFields(
  v: TrackingFieldValues,
): { ok: true; value: TrackingDefaults } | { ok: false; error: string } {
  const lifetime = whole(v.lifetimeLimit, "Lifetime cap", 1, 100);
  if ("error" in lifetime) return { ok: false, error: lifetime.error! };
  let periodLimit: number | null = null;
  if (v.periodLimit.trim() !== "") {
    const p = whole(v.periodLimit, "Period cap", 1, 100);
    if ("error" in p) return { ok: false, error: p.error! };
    periodLimit = p.value!;
  }
  const days = whole(v.periodDays, "Period length", 1, 365);
  if ("error" in days) return { ok: false, error: days.error! };
  return {
    ok: true,
    value: {
      lifetimeLimit: lifetime.value!,
      periodLimit,
      periodDays: days.value!,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Calendar                                                            */
/* ------------------------------------------------------------------ */

export type CalendarCell = {
  key: string;
  count: number;
  future: boolean;
};

/**
 * Column-major heatmap cells (Mon→Sun per week, oldest week first) ending
 * with the current week. Pair with `grid-flow-col grid-rows-7`.
 */
export function buildCalendar(
  appliedAt: (string | undefined | null)[],
  now = new Date(),
  weeks = 12,
): { cells: CalendarCell[]; total: number; max: number } {
  const counts = new Map<string, number>();
  for (const iso of appliedAt) {
    if (!iso) continue;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) continue;
    const key = localDateKey(d);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }

  const today = startOfDay(now);
  const mondayOffset = (today.getDay() + 6) % 7; // Mon = 0
  const start = new Date(today);
  start.setDate(start.getDate() - mondayOffset - (weeks - 1) * 7);

  const cells: CalendarCell[] = [];
  let total = 0;
  let max = 0;
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const key = localDateKey(d);
    const future = d.getTime() > today.getTime();
    const count = future ? 0 : (counts.get(key) ?? 0);
    total += count;
    max = Math.max(max, count);
    cells.push({ key, count, future });
  }
  return { cells, total, max };
}

/* ------------------------------------------------------------------ */
/* URLs                                                                */
/* ------------------------------------------------------------------ */

/**
 * Turns user input like "openai.com" into "https://openai.com/". Returns ""
 * for blank input and null for anything that isn't a valid http(s) URL.
 */
export function normalizeUrl(raw?: string | null): string | null {
  const text = (raw ?? "").trim();
  if (!text) return "";
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Compensation                                                        */
/* ------------------------------------------------------------------ */

const CURRENCY_SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£" };

/** "266000-400000 USD" -> "$266k–$400k". Anything else is returned as-is. */
export function formatCompensation(raw?: string | null): string {
  const text = (raw ?? "").trim();
  const m = text.match(/^(\d{4,7})\s*[-–]\s*(\d{4,7})(?:\s*([A-Za-z]{3}))?$/);
  if (!m) return text;
  const code = m[3]?.toUpperCase();
  const symbol = code ? (CURRENCY_SYMBOLS[code] ?? "") : "";
  const k = (n: string) => `${symbol}${Math.round(Number(n) / 1000)}k`;
  const range = `${k(m[1])}–${k(m[2])}`;
  return code && !symbol ? `${range} ${code}` : range;
}
