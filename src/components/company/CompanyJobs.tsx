import { useMemo, useState } from "react";
import { Banknote, ExternalLink, MapPin, Search } from "lucide-react";
import type { CompanyJob } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  formatCompensation,
  formatShortDate,
  jobFilterCounts,
  jobMatchesFilter,
  relativeDay,
  searchJobs,
  sortJobs,
  STATUS_STYLES,
  type JobFilter,
} from "@/lib/company";
import { EmptyState, Panel, PanelHeader, ScoreBadge, StatusBadge } from "./primitives";

const PAGE_SIZE = 25;

const FILTERS: { id: JobFilter; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "applied", label: "Applied" },
  { id: "skipped", label: "Skipped" },
  { id: "all", label: "All" },
];

const EMPTY_COPY: Record<JobFilter, { title: string; description: string }> = {
  open: {
    title: "No open roles",
    description: "New roles from scans will show up here.",
  },
  applied: {
    title: "No applications yet",
    description: "Roles you apply to are listed here with their status.",
  },
  skipped: {
    title: "Nothing skipped",
    description: "Roles you skip from the inbox end up here.",
  },
  all: {
    title: "No roles linked yet",
    description: "Run a scan or capture a job to see roles for this company.",
  },
};

export function CompanyJobs({ jobs }: { jobs: CompanyJob[] }) {
  const counts = useMemo(() => jobFilterCounts(jobs), [jobs]);
  const [filter, setFilter] = useState<JobFilter>(() =>
    counts.open > 0 || counts.applied === 0 ? "open" : "applied",
  );
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);

  const visible = useMemo(
    () =>
      sortJobs(searchJobs(jobs.filter((j) => jobMatchesFilter(j, filter)), query)),
    [jobs, filter, query],
  );
  const shown = visible.slice(0, limit);
  const empty = query.trim()
    ? { title: "No matches", description: "Try a different search." }
    : EMPTY_COPY[filter];

  return (
    <Panel>
      <PanelHeader
        title="Roles"
        description={`${jobs.length} total · sorted by status, then best fit`}
      />

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-3">
        <div
          role="tablist"
          aria-label="Filter roles"
          className="inline-flex max-w-full overflow-x-auto rounded-lg bg-muted p-0.5"
        >
          {FILTERS.map(({ id, label }) => {
            const active = filter === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setFilter(id);
                  setLimit(PAGE_SIZE);
                }}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                <span
                  className={cn(
                    "tabular-nums",
                    active ? "text-muted-foreground" : "text-muted-foreground/70",
                  )}
                >
                  {counts[id]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-56">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(PAGE_SIZE);
            }}
            placeholder="Search roles…"
            aria-label="Search roles"
            className="pl-8"
          />
        </div>
      </div>

      {shown.length ? (
        <ul className="divide-y divide-border border-t border-border">
          {shown.map((job) => (
            <JobRow key={job.id ?? job.url} job={job} />
          ))}
        </ul>
      ) : (
        <div className="border-t border-border">
          <EmptyState {...empty} />
        </div>
      )}

      {visible.length > shown.length ? (
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-3">
          <span className="text-xs text-muted-foreground">
            Showing {shown.length} of {visible.length}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setLimit((n) => n + PAGE_SIZE)}
          >
            Show more
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}

function JobRow({ job }: { job: CompanyJob }) {
  const status = job.status ?? "inbox";
  const submittedOn = job.appliedAt ? formatShortDate(job.appliedAt) : null;
  return (
    <li className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
      <span
        aria-hidden
        className={cn("mt-[7px] size-2 shrink-0 rounded-full", STATUS_STYLES[status].dot)}
      />
      <div className="min-w-0 flex-1">
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer"
          className="line-clamp-2 text-sm leading-snug font-medium hover:underline"
        >
          {job.role || "Untitled role"}
        </a>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {status !== "inbox" ? <StatusBadge status={status} /> : null}
          {job.location ? (
            <span className="inline-flex min-w-0 max-w-full items-center gap-1" title={job.location}>
              <MapPin className="size-3 shrink-0" />
              <span className="truncate sm:max-w-[34ch]">{job.location}</span>
            </span>
          ) : null}
          {job.compensation ? (
            <span className="inline-flex min-w-0 items-center gap-1" title={job.compensation}>
              <Banknote className="size-3 shrink-0" />
              <span className="truncate sm:max-w-[22ch]">
                {formatCompensation(job.compensation)}
              </span>
            </span>
          ) : null}
          {submittedOn ? (
            <span>Applied {submittedOn}</span>
          ) : job.postedAt ? (
            <span>Posted {relativeDay(job.postedAt) || formatShortDate(job.postedAt)}</span>
          ) : null}
        </div>
        {job.verdict ? (
          <p className="mt-1.5 line-clamp-2 text-xs text-muted-foreground/90">
            {job.verdict}
          </p>
        ) : null}
      </div>
      <div className="flex shrink-0 items-center gap-1.5 pt-px">
        {job.score != null ? (
          <ScoreBadge score={job.score} />
        ) : (
          <span className="hidden min-w-10 sm:block" aria-hidden />
        )}
        <a
          href={job.url}
          target="_blank"
          rel="noreferrer"
          aria-label={`Open ${job.role || "posting"} in a new tab`}
          className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ExternalLink className="size-3.5" />
        </a>
      </div>
    </li>
  );
}
