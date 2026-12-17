import { ChevronDown, ChevronRight } from "lucide-react";
import type { InboxJob, VerifyVerdict } from "@/api";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CompanyLogo } from "@/components/CompanyLogo";
import { ScoreBadge } from "@/components/company/primitives";
import { MonthHeatStrip } from "@/components/pipeline/MonthHeatStrip";
import { trackingUsage } from "@/lib/company";
import type { PipelineCompanyGroup } from "@/lib/pipeline-groups";
import type { JobsSortKey, JobsSortState } from "@/lib/jobs-sort";
import { cn } from "@/lib/utils";

export type JobsSelectScope = "all" | "evaluated" | "unevaluated";

function jobKey(job: InboxJob): string {
  return String(job.id ?? job.url);
}

function selectionState(
  urls: string[],
  checked: Set<string>,
): boolean | "indeterminate" {
  let selected = 0;
  for (const url of urls) {
    if (checked.has(url)) selected += 1;
  }
  if (selected === 0) return false;
  if (selected === urls.length) return true;
  return "indeterminate";
}

function scoreRangeLabel(group: PipelineCompanyGroup): string {
  if (group.maxScore === null) return "Not scored";
  if (group.minScore === group.maxScore) {
    return `${group.maxScore.toFixed(1)}/5`;
  }
  return `${group.minScore!.toFixed(1)}–${group.maxScore.toFixed(1)}/5`;
}

function SortHead({
  sortKey,
  label,
  sort,
  onSort,
  className,
  align = "left",
}: {
  sortKey: JobsSortKey;
  label: string;
  sort: JobsSortState;
  onSort: (key: JobsSortKey) => void;
  className?: string;
  align?: "left" | "right" | "center";
}) {
  const active = sort?.key === sortKey;
  const arrow = active ? (sort.dir === "asc" ? "↑" : "↓") : "↕";
  return (
    <button
      type="button"
      className={cn(
        "hover:text-foreground",
        align === "right" && "text-right",
        align === "center" && "text-center",
        className,
      )}
      onClick={() => onSort(sortKey)}
      aria-sort={
        active ? (sort.dir === "asc" ? "ascending" : "descending") : "none"
      }
    >
      {label}
      <span aria-hidden="true" className="ml-0.5 opacity-60">
        {arrow}
      </span>
    </button>
  );
}

function CompanyContextCells({
  group,
  rowSpan = 1,
  onInboxDrilldown,
  onOpenCompany,
}: {
  group: PipelineCompanyGroup;
  rowSpan?: number;
  onInboxDrilldown?: (slug: string) => void;
  onOpenCompany?: (name: string) => void;
}) {
  const c = group.company;
  const applied = c?.counts.lifetimeApplied ?? 0;
  const limit = c?.lifetimeLimit ?? 0;
  const remaining = Math.max(0, limit - applied);
  const atLimit = c?.atLimit ?? false;
  const inbox = c?.counts.inbox ?? 0;
  const usage = c ? trackingUsage(c) : null;
  const cell =
    "company-context align-top border-l border-border bg-muted/20 px-1.5 py-2";

  return (
    <>
      <td rowSpan={rowSpan} className={cell}>
        <button
          type="button"
          className="min-w-0 text-left"
          title={
            c
              ? `View application history at ${group.name}`
              : "No company record yet"
          }
          onClick={() => onOpenCompany?.(group.name)}
        >
          <strong
            className={cn(
              "block text-sm font-medium tabular-nums",
              atLimit && "text-amber-600 dark:text-amber-400",
            )}
          >
            {applied}
          </strong>
          <span className="mt-0.5 block text-[10px] leading-tight text-muted-foreground">
            {atLimit ? "At limit" : `${remaining} remaining`}
            {limit ? ` · limit ${limit}` : ""}
            {usage?.period
              ? ` · ${usage.period.used}/${usage.period.limit} / ${usage.period.days}d`
              : ""}
          </span>
        </button>
      </td>
      <td rowSpan={rowSpan} className={cn(cell, "min-w-0")}>
        <MonthHeatStrip
          companyName={group.name}
          appliedAts={c?.appliedAts ?? []}
          undatedApplied={c?.undatedApplied ?? 0}
        />
      </td>
      <td rowSpan={rowSpan} className={cell}>
        {c?.slug && onInboxDrilldown ? (
          <button
            type="button"
            className="min-w-0 text-left"
            title={`Show ${inbox} inbox job${inbox === 1 ? "" : "s"} at ${group.name}`}
            onClick={() => onInboxDrilldown(c.slug)}
          >
            <span className="block text-sm font-medium text-primary tabular-nums">
              {inbox}
            </span>
            <span className="mt-0.5 block text-[10px] leading-tight text-muted-foreground">
              {inbox === 1 ? "pending role" : "pending roles"}
            </span>
          </button>
        ) : (
          <div className="min-w-0">
            <span className="block text-sm font-medium tabular-nums text-muted-foreground">
              {inbox}
            </span>
            <span className="mt-0.5 block text-[10px] leading-tight text-muted-foreground">
              {inbox === 1 ? "pending role" : "pending roles"}
            </span>
          </div>
        )}
      </td>
    </>
  );
}

export function GroupedJobsList({
  groups,
  sort,
  onSort,
  selectedId,
  onSelect,
  checked,
  onToggleChecked,
  onToggleAll,
  onToggleGroup,
  onSelectScope,
  evaluatedCount = 0,
  unevaluatedCount = 0,
  allChecked,
  selectHint,
  showRowChecks,
  collapsed,
  onToggleCollapse,
  onCollapseAll,
  onExpandAll,
  allCollapsed,
  listRef,
  isInbox,
  verdicts,
  onOpenCompany,
  onInboxDrilldown,
}: {
  groups: PipelineCompanyGroup[];
  sort: JobsSortState;
  onSort: (key: JobsSortKey) => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  checked: Set<string>;
  onToggleChecked: (url: string, on: boolean) => void;
  onToggleAll: (on: boolean) => void;
  onToggleGroup: (urls: string[], on: boolean) => void;
  /** Inbox-only bulk selection scopes beyond selecting every shown job. */
  onSelectScope?: (scope: JobsSelectScope) => void;
  evaluatedCount?: number;
  unevaluatedCount?: number;
  allChecked: boolean;
  selectHint: string;
  showRowChecks: boolean;
  collapsed: Set<string>;
  onToggleCollapse: (key: string) => void;
  onCollapseAll: () => void;
  onExpandAll: () => void;
  allCollapsed: boolean;
  listRef?: React.RefObject<HTMLDivElement | null>;
  isInbox: boolean;
  verdicts: Record<string, VerifyVerdict>;
  onOpenCompany?: (name: string) => void;
  onInboxDrilldown?: (slug: string) => void;
}) {
  const visibleUrls = groups.flatMap((group) => group.jobs.map((job) => job.url));
  const allState = selectionState(visibleUrls, checked);

  return (
    <div className="flex min-h-0 flex-col">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-card px-2.5 py-1.5 text-[11px] text-muted-foreground">
        {showRowChecks ? (
          <>
            <Checkbox
              checked={allState}
              onCheckedChange={() => onToggleAll(allState !== true)}
              aria-label="Select all jobs"
            />
            {isInbox && onSelectScope ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="More selection options"
                  >
                    <ChevronDown className="size-3.5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-auto min-w-44">
                  <DropdownMenuItem onSelect={() => onSelectScope("all")}>
                    Select all
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={evaluatedCount === 0}
                    onSelect={() => onSelectScope("evaluated")}
                  >
                    Select evaluated
                    {evaluatedCount > 0 ? ` (${evaluatedCount})` : ""}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={unevaluatedCount === 0}
                    onSelect={() => onSelectScope("unevaluated")}
                  >
                    Select unevaluated
                    {unevaluatedCount > 0 ? ` (${unevaluatedCount})` : ""}
                  </DropdownMenuItem>
                  {checked.size > 0 ? (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => onToggleAll(false)}>
                        Clear selection
                      </DropdownMenuItem>
                    </>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            <span className="min-w-0 flex-1 truncate">{selectHint}</span>
            {isInbox && onSelectScope && allChecked ? (
              <>
                <button
                  type="button"
                  className="shrink-0 text-[11px] text-primary hover:underline disabled:pointer-events-none disabled:opacity-50"
                  disabled={evaluatedCount === 0}
                  onClick={() => onSelectScope("evaluated")}
                >
                  Select evaluated
                </button>
                <button
                  type="button"
                  className="shrink-0 text-[11px] text-primary hover:underline disabled:pointer-events-none disabled:opacity-50"
                  disabled={unevaluatedCount === 0}
                  onClick={() => onSelectScope("unevaluated")}
                >
                  Select unevaluated
                </button>
              </>
            ) : null}
          </>
        ) : (
          <span className="min-w-0 flex-1" />
        )}
        <span className="text-[10px] tracking-wide uppercase">
          Grouped by company
        </span>
        <button
          type="button"
          className="text-[11px] text-primary hover:underline"
          onClick={allCollapsed ? onExpandAll : onCollapseAll}
        >
          {allCollapsed ? "Expand all" : "Collapse all"}
        </button>
      </div>

      <div
        ref={listRef}
        className="grouped-table-scroll min-w-0 overflow-x-auto"
        role="region"
        aria-label="Company grouped applications"
        tabIndex={0}
      >
        <table className="w-full table-fixed border-collapse text-left">
          <colgroup>
            {showRowChecks ? <col className="w-8" /> : null}
            <col />
            <col className="w-[4.5rem]" />
            <col className="w-12" />
            <col className="w-[14%]" />
            <col className="w-[18%]" />
            <col className="w-[11%]" />
          </colgroup>
          <thead>
            <tr className="border-b border-border bg-card text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
              {showRowChecks ? (
                <th scope="col" className="px-1.5 py-1.5" />
              ) : null}
              <th scope="col" className="px-2 py-1.5">
                <SortHead
                  sortKey="job"
                  label="Role"
                  sort={sort}
                  onSort={onSort}
                />
              </th>
              <th scope="col" className="px-1.5 py-1.5">
                <SortHead
                  sortKey="posted"
                  label="Posted"
                  sort={sort}
                  onSort={onSort}
                />
              </th>
              <th scope="col" className="px-1.5 py-1.5 text-right">
                <SortHead
                  sortKey="score"
                  label="Score"
                  sort={sort}
                  onSort={onSort}
                  align="right"
                  className="w-full"
                />
              </th>
              <th scope="col" className="px-1.5 py-1.5">
                <SortHead
                  sortKey="applied"
                  label="Applied"
                  sort={sort}
                  onSort={onSort}
                />
              </th>
              <th scope="col" className="px-1.5 py-1.5">
                Past 12 months
              </th>
              <th scope="col" className="px-1.5 py-1.5">
                <SortHead
                  sortKey="inbox"
                  label="In inbox"
                  sort={sort}
                  onSort={onSort}
                />
              </th>
            </tr>
          </thead>
          {groups.map((group) => {
            const closed = collapsed.has(group.key);
            const groupUrls = group.jobs.map((job) => job.url);
            const groupState = selectionState(groupUrls, checked);
            return (
              <tbody key={group.key}>
                <tr className="border-t border-border bg-muted/30">
                  {showRowChecks ? (
                    <td className="px-1.5 py-2 align-middle">
                      <Checkbox
                        checked={groupState}
                        onCheckedChange={() =>
                          onToggleGroup(groupUrls, groupState !== true)
                        }
                        aria-label={`Select all ${group.name} jobs`}
                      />
                    </td>
                  ) : null}
                  <th
                    colSpan={6}
                    scope="rowgroup"
                    className="px-2.5 py-2 font-medium"
                  >
                    <div className="flex min-h-[26px] items-center gap-2.5">
                      <button
                        type="button"
                        className="inline-flex shrink-0 text-muted-foreground hover:text-foreground"
                        aria-expanded={!closed}
                        aria-label={`${closed ? "Expand" : "Collapse"} ${group.name}`}
                        onClick={() => onToggleCollapse(group.key)}
                      >
                        <ChevronRight
                          className={cn(
                            "size-3.5 transition-transform",
                            !closed && "rotate-90",
                          )}
                        />
                      </button>
                      <button
                        type="button"
                        className="flex min-w-0 items-center gap-2 hover:text-primary"
                        onClick={() => onOpenCompany?.(group.name)}
                      >
                        <CompanyLogo name={group.name} size={22} />
                        <span className="truncate text-[13px] font-medium">
                          {group.name}
                        </span>
                      </button>
                      <span className="shrink-0 text-[11px] font-normal text-muted-foreground">
                        {group.jobs.length}{" "}
                        {group.jobs.length === 1 ? "job" : "jobs"}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground tabular-nums">
                        {scoreRangeLabel(group)}
                      </span>
                      <button
                        type="button"
                        className="ml-auto shrink-0 text-[11px] font-normal text-primary hover:underline"
                        onClick={() => onOpenCompany?.(group.name)}
                      >
                        Company page →
                      </button>
                    </div>
                  </th>
                </tr>

                {closed ? (
                  <tr className="border-b border-border">
                    {showRowChecks ? <td className="px-1.5" /> : null}
                    <td className="px-2 py-2" colSpan={3}>
                      <button
                        type="button"
                        className="text-[12px] text-primary hover:underline"
                        onClick={() => onToggleCollapse(group.key)}
                      >
                        Show {group.jobs.length} jobs
                      </button>
                    </td>
                    <CompanyContextCells
                      group={group}
                      onInboxDrilldown={onInboxDrilldown}
                      onOpenCompany={onOpenCompany}
                    />
                  </tr>
                ) : (
                  group.jobs.map((job, index) => {
                    const id = jobKey(job);
                    const active = selectedId === id;
                    const meta = [job.location, job.compensation]
                      .filter(Boolean)
                      .join(" · ");
                    return (
                      <tr
                        key={id}
                        data-job-id={id}
                        className={cn(
                          "border-b border-border/70",
                          active ? "row-selected" : "hover:bg-muted/40",
                        )}
                      >
                        {showRowChecks ? (
                          <td className="px-1.5 py-1.5 align-middle">
                            <Checkbox
                              checked={checked.has(job.url)}
                              onCheckedChange={(v) =>
                                onToggleChecked(job.url, v === true)
                              }
                              aria-label={`Select ${job.role || job.url}`}
                            />
                          </td>
                        ) : null}
                        <td className="min-w-0 px-2 py-1.5 align-middle">
                          <button
                            type="button"
                            className="block w-full min-w-0 text-left"
                            onClick={() => onSelect(id)}
                          >
                            <span className="block truncate text-[13px] leading-tight font-medium">
                              {job.role || "Role"}
                            </span>
                            {meta ? (
                              <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
                                {meta}
                                {job.labels?.repost ? " · repost" : ""}
                              </span>
                            ) : null}
                          </button>
                        </td>
                        <td className="px-1.5 py-1.5 align-middle">
                          <button
                            type="button"
                            className="block w-full truncate text-left text-[11px] text-muted-foreground"
                            onClick={() => onSelect(id)}
                          >
                            {job.postedAt || "—"}
                          </button>
                        </td>
                        <td className="px-1.5 py-1.5 text-right align-middle">
                          <button
                            type="button"
                            className="inline-flex max-w-full items-center justify-end gap-1"
                            onClick={() => onSelect(id)}
                          >
                            <ScoreBadge
                              score={job.score}
                              className="h-5 min-w-9 shrink-0 text-[10px]"
                            />
                            {isInbox && verdicts[job.url] === "active" ? (
                              <span
                                className="rounded border border-border px-1 font-mono text-[9px] text-emerald-500"
                                title="Verified available"
                              >
                                LIVE
                              </span>
                            ) : null}
                            {isInbox && verdicts[job.url] === "uncertain" ? (
                              <span
                                className="rounded border border-border px-1 font-mono text-[9px] text-muted-foreground"
                                title="Couldn't determine availability"
                              >
                                ?
                              </span>
                            ) : null}
                            {job.labels?.repost ? (
                              <span className="rounded border border-border px-1 font-mono text-[9px] text-muted-foreground">
                                RP
                              </span>
                            ) : null}
                          </button>
                        </td>
                        {index === 0 ? (
                          <CompanyContextCells
                            group={group}
                            rowSpan={group.jobs.length}
                            onInboxDrilldown={onInboxDrilldown}
                            onOpenCompany={onOpenCompany}
                          />
                        ) : null}
                      </tr>
                    );
                  })
                )}
              </tbody>
            );
          })}
        </table>
      </div>

      <p className="mt-2 px-2.5 pb-2 text-[11px] text-muted-foreground">
        Applied counts include all recorded submissions to the company, even
        outside this view. Each box is one calendar month, oldest to newest.
      </p>
    </div>
  );
}
