import type { CompanySummary, InboxJob } from "@/api";
import {
  sortInboxJobs,
  type JobsSortKey,
  type JobsSortState,
} from "@/lib/jobs-sort";

export type MonthBucket = {
  key: string;
  label: string;
  count: number;
};

export type PipelineCompanyGroup = {
  key: string;
  company: CompanySummary | null;
  name: string;
  slug: string | null;
  jobs: InboxJob[];
  minScore: number | null;
  maxScore: number | null;
};

function todayKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Current calendar month plus the previous eleven. Counts are submission
 * dates only (YYYY-MM from ISO strings). Future months relative to `today`
 * are not included in the window; dates after today are skipped.
 */
export function applicationMonths(
  appliedAts: (string | null | undefined)[],
  today: string = todayKey(),
): MonthBucket[] {
  const [year, month] = today.split("-").map(Number);
  const months: MonthBucket[] = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 12 + i, 1));
    const key = d.toISOString().slice(0, 7);
    return {
      key,
      label: d.toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
      count: 0,
    };
  });
  for (const at of appliedAts) {
    if (!at || at.slice(0, 10) > today) continue;
    const entry = months.find((m) => m.key === at.slice(0, 7));
    if (entry) entry.count += 1;
  }
  return months;
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase();
}

/** Match a job company string to a CompanySummary by name or alias. */
export function findCompanyForJob(
  companyName: string | undefined | null,
  companies: CompanySummary[],
): CompanySummary | null {
  const key = normalizeName(companyName || "");
  if (!key) return null;
  for (const c of companies) {
    if (normalizeName(c.name) === key) return c;
    if (c.aliases.some((a) => normalizeName(a) === key)) return c;
  }
  return null;
}

function scoreOf(job: InboxJob): number | null {
  return typeof job.score === "number" && Number.isFinite(job.score)
    ? job.score
    : null;
}

function jobSortForWithinGroup(sort: JobsSortState): JobsSortState {
  if (!sort) return null;
  const within: JobsSortKey[] = ["job", "posted", "score"];
  if (within.includes(sort.key)) return sort;
  // Group-level keys (applied / inbox / company): keep jobs in score desc
  // within the group so ordering stays predictable.
  return { key: "score", dir: sort.dir };
}

function compareGroups(
  a: PipelineCompanyGroup,
  b: PipelineCompanyGroup,
  sort: JobsSortState,
): number {
  const dir = sort?.dir === "asc" ? 1 : -1;
  const key = sort?.key ?? "score";
  let result = 0;

  if (key === "score") {
    const x = sort?.dir === "asc" ? a.minScore : a.maxScore;
    const y = sort?.dir === "asc" ? b.minScore : b.maxScore;
    if ((x === null) !== (y === null)) return x === null ? 1 : -1;
    result = x === null || y === null ? 0 : x - y;
  } else if (key === "company") {
    result = a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  } else if (key === "applied") {
    const ax = a.company?.counts.lifetimeApplied ?? 0;
    const bx = b.company?.counts.lifetimeApplied ?? 0;
    result = ax - bx;
  } else if (key === "inbox") {
    const ax = a.company?.counts.inbox ?? 0;
    const bx = b.company?.counts.inbox ?? 0;
    result = ax - bx;
  } else if (key === "posted") {
    const aPosted = a.jobs[0]?.postedAt || "";
    const bPosted = b.jobs[0]?.postedAt || "";
    result = aPosted.localeCompare(bPosted);
  } else if (key === "job") {
    result = (a.jobs[0]?.role || "").localeCompare(b.jobs[0]?.role || "", undefined, {
      sensitivity: "base",
    });
  }

  if (result !== 0) return result * dir;
  return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}

/**
 * Group jobs by employer. Company-wide counts come from `companies` and are
 * not filtered by the current status tab. Optional `companySlug` narrows to
 * one employer (inbox drill-down).
 */
export function groupJobsByCompany(
  jobs: InboxJob[],
  companies: CompanySummary[],
  sort: JobsSortState = { key: "score", dir: "desc" },
  companySlug: string | null = null,
): PipelineCompanyGroup[] {
  const buckets = new Map<
    string,
    { company: CompanySummary | null; name: string; jobs: InboxJob[] }
  >();

  for (const job of jobs) {
    const matched = findCompanyForJob(job.company, companies);
    if (companySlug) {
      const matchesSlug = matched
        ? matched.slug === companySlug
        : normalizeName(job.company || "") === normalizeName(companySlug);
      if (!matchesSlug) continue;
    }

    const name = matched?.name || job.company?.trim() || "Unknown";
    const key = matched?.slug || `name:${normalizeName(name)}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { company: matched, name, jobs: [] };
      buckets.set(key, bucket);
    }
    bucket.jobs.push(job);
  }

  const within = jobSortForWithinGroup(sort);
  const groups: PipelineCompanyGroup[] = [...buckets.entries()].map(
    ([key, bucket]) => {
      const sortedJobs = sortInboxJobs(bucket.jobs, within);
      const scores = sortedJobs.map(scoreOf).filter((s): s is number => s != null);
      return {
        key,
        company: bucket.company,
        name: bucket.name,
        slug: bucket.company?.slug ?? null,
        jobs: sortedJobs,
        minScore: scores.length ? Math.min(...scores) : null,
        maxScore: scores.length ? Math.max(...scores) : null,
      };
    },
  );

  return groups.sort((a, b) => compareGroups(a, b, sort));
}
