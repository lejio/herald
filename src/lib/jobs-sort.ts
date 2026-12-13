import type { InboxJob, JobStatus } from "../api";

/** Job-row keys plus company-group keys used by the grouped pipeline. */
export type JobsSortKey =
  | "job"
  | "posted"
  | "score"
  | "company"
  | "applied"
  | "inbox";
export type JobsSortDir = "asc" | "desc";

export type JobsSortState = {
  key: JobsSortKey;
  dir: JobsSortDir;
} | null;

/** Default client sort: Score desc on Evaluate+; API order on Inbox. */
export function defaultJobsSort(status: JobStatus): JobsSortState {
  if (status === "inbox") return null;
  return { key: "score", dir: "desc" };
}

export function toggleJobsSort(
  current: JobsSortState,
  key: JobsSortKey,
): JobsSortState {
  if (!current || current.key !== key) return { key, dir: "desc" };
  return { key, dir: current.dir === "desc" ? "asc" : "desc" };
}

function compareText(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: "base" });
}

function postedTime(job: InboxJob): number {
  const t = Date.parse(job.postedAt || "");
  return Number.isFinite(t) ? t : 0;
}

function knownScore(job: InboxJob): number | null {
  return typeof job.score === "number" && Number.isFinite(job.score)
    ? job.score
    : null;
}

/** Sort keys that order individual job rows (not company groups). */
const JOB_ROW_KEYS: JobsSortKey[] = ["job", "posted", "score"];

export function sortInboxJobs(
  jobs: InboxJob[],
  sort: JobsSortState,
): InboxJob[] {
  if (!sort) return jobs;
  const { key, dir } = sort;
  if (!JOB_ROW_KEYS.includes(key)) return jobs;
  const mul = dir === "asc" ? 1 : -1;
  return [...jobs].sort((a, b) => {
    let cmp = 0;
    if (key === "job") {
      cmp = compareText(a.role || "", b.role || "");
      if (cmp === 0) cmp = compareText(a.company || "", b.company || "");
    } else if (key === "posted") {
      cmp = postedTime(a) - postedTime(b);
    } else {
      const aScore = knownScore(a);
      const bScore = knownScore(b);
      // Unscored jobs always sort last, regardless of direction.
      if ((aScore === null) !== (bScore === null)) {
        return aScore === null ? 1 : -1;
      }
      cmp = aScore === null || bScore === null ? 0 : aScore - bScore;
    }
    if (cmp !== 0) return cmp * mul;
    return (a.id ?? 0) - (b.id ?? 0);
  });
}
