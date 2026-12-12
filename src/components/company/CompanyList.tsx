import type { ReactNode } from "react";
import type { CompanySummary } from "@/api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { cn } from "@/lib/utils";
import { routeToHash } from "@/lib/routing";
import { relativeDay, trackingUsage } from "@/lib/company";
import { EmptyState, Panel, Pill, ScoreBadge, UsageMeter } from "./primitives";

export type CompanyFilter = "all" | "following" | "applied" | "cap" | "blacklisted";
export type CompanySort = "name" | "open" | "fit" | "recent";

export const COMPANY_FILTERS: { id: CompanyFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "following", label: "Following" },
  { id: "applied", label: "Applied" },
  { id: "cap", label: "At cap" },
  { id: "blacklisted", label: "Blacklisted" },
];

export const COMPANY_SORTS: { id: CompanySort; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "open", label: "Most open roles" },
  { id: "fit", label: "Best fit" },
  { id: "recent", label: "Recently applied" },
];

export function matchesCompanyFilter(c: CompanySummary, f: CompanyFilter) {
  switch (f) {
    case "following":
      return c.tracked && !c.blacklisted;
    case "applied":
      return c.counts.lifetimeApplied > 0;
    case "cap":
      return c.atLimit && !c.blacklisted;
    case "blacklisted":
      return c.blacklisted;
    default:
      return true;
  }
}

export function sortCompanies(list: CompanySummary[], sort: CompanySort) {
  const byName = (a: CompanySummary, b: CompanySummary) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  return [...list].sort((a, b) => {
    switch (sort) {
      case "open":
        return b.counts.inbox - a.counts.inbox || byName(a, b);
      case "fit":
        return (b.bestScore ?? -1) - (a.bestScore ?? -1) || byName(a, b);
      case "recent":
        return (
          (b.lastApplied ? Date.parse(b.lastApplied) : 0) -
            (a.lastApplied ? Date.parse(a.lastApplied) : 0) || byName(a, b)
        );
      default:
        return byName(a, b);
    }
  });
}

const COLUMNS =
  "md:grid-cols-[minmax(0,1fr)_4.5rem_4rem_9.5rem_6rem] lg:grid-cols-[minmax(0,1fr)_5rem_4.5rem_12rem_6.5rem]";

export function CompanyList({
  companies,
  emptyAction,
}: {
  companies: CompanySummary[];
  emptyAction?: ReactNode;
}) {
  if (!companies.length) {
    return (
      <Panel>
        <EmptyState
          title="No companies match"
          description="Try a different search or filter."
          action={emptyAction}
        />
      </Panel>
    );
  }

  return (
    <Panel className="overflow-hidden">
      <div
        className={cn(
          "hidden items-center gap-4 border-b border-border bg-muted/30 px-4 py-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase md:grid",
          COLUMNS,
        )}
      >
        <span>Company</span>
        <span className="text-right">Open</span>
        <span className="text-center">Fit</span>
        <span>Applications</span>
        <span className="text-right">Last applied</span>
      </div>
      <ul className="divide-y divide-border">
        {companies.map((c) => (
          <CompanyRow key={c.slug} company={c} />
        ))}
      </ul>
    </Panel>
  );
}

function CompanyRow({ company: c }: { company: CompanySummary }) {
  const usage = trackingUsage(c);
  return (
    <li>
      <a
        href={routeToHash({ section: "sources", kind: "companies", slug: c.slug })}
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/50",
          c.blacklisted && "bg-destructive/6 hover:bg-destructive/10 focus-visible:bg-destructive/12",
          COLUMNS,
        )}
      >
        <div className="flex min-w-0 items-center gap-3">
          <CompanyLogo name={c.name} size={32} />
          <div className="min-w-0">
            <p className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-medium">{c.name}</span>
              {c.blacklisted ? (
                <Pill tone="danger">Blacklisted</Pill>
              ) : c.atLimit ? (
                <Pill tone="warn">At cap</Pill>
              ) : null}
            </p>
            <p className="mt-0.5 truncate text-xs text-muted-foreground md:hidden">
              {c.counts.inbox} open · {usage.lifetime.used}/{usage.lifetime.limit} applied
            </p>
            {!c.tracked && !c.blacklisted ? (
              <p className="mt-0.5 hidden text-xs text-muted-foreground md:block">
                Not following
              </p>
            ) : null}
          </div>
        </div>

        <span className="hidden text-right text-sm tabular-nums md:block">
          {c.counts.inbox || <span className="text-muted-foreground/50">0</span>}
        </span>
        <span className="hidden justify-center md:flex">
          <ScoreBadge score={c.bestScore} />
        </span>
        <div className="hidden items-center gap-2.5 md:flex">
          <UsageMeter
            ratio={usage.lifetime.ratio}
            label={`${c.name} applications used`}
            className="min-w-0 flex-1"
          />
          <span className="w-9 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
            {usage.lifetime.used}/{usage.lifetime.limit}
          </span>
        </div>
        <span className="hidden text-right text-xs text-muted-foreground md:block">
          {c.lastApplied ? relativeDay(c.lastApplied) : "—"}
        </span>

        <ScoreBadge score={c.bestScore} className="md:hidden" />
      </a>
    </li>
  );
}
