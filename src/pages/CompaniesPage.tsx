import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { Plus, Search } from "lucide-react";
import {
  api,
  type CompanyDetail,
  type CompanySummary,
  type TrackingDefaults,
} from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { trackingUsage } from "@/lib/company";
import {
  COMPANY_FILTERS,
  COMPANY_SORTS,
  CompanyList,
  matchesCompanyFilter,
  sortCompanies,
  type CompanyFilter,
  type CompanySort,
} from "@/components/company/CompanyList";
import { CompanyHeader } from "@/components/company/CompanyHeader";
import { CompanyJobs } from "@/components/company/CompanyJobs";
import { CompanySettingsDialog } from "@/components/company/CompanySettingsDialog";
import { CompanyStats } from "@/components/company/CompanyStats";
import {
  ActivityTimeline,
  ApplicationCalendar,
  NotesCard,
  TrackingCard,
} from "@/components/company/CompanySidebar";

type Props = {
  slug?: string;
  onOpenSlug: (slug: string) => void;
  onClearSlug: () => void;
};

export function CompaniesPage({ slug, onOpenSlug, onClearSlug }: Props) {
  return slug ? (
    <CompanyDetailView key={slug} slug={slug} onBack={onClearSlug} />
  ) : (
    <CompanyListView onOpenSlug={onOpenSlug} />
  );
}

/* ------------------------------------------------------------------ */
/* List                                                                */
/* ------------------------------------------------------------------ */

function CompanyListView({ onOpenSlug }: { onOpenSlug: (slug: string) => void }) {
  const [companies, setCompanies] = useState<CompanySummary[] | null>(null);
  const [defaults, setDefaults] = useState<TrackingDefaults | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CompanyFilter>("all");
  const [sort, setSort] = useState<CompanySort>("name");
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const [list, tracking] = await Promise.all([
      api.companies(),
      api.trackingDefaults(),
    ]);
    setCompanies(list.companies);
    setDefaults(tracking.tracking);
  }, []);

  useEffect(() => {
    load().catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [load]);

  const counts = useMemo(() => {
    const list = companies ?? [];
    return Object.fromEntries(
      COMPANY_FILTERS.map(({ id }) => [id, list.filter((c) => matchesCompanyFilter(c, id)).length]),
    ) as Record<CompanyFilter, number>;
  }, [companies]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (companies ?? []).filter(
      (c) =>
        matchesCompanyFilter(c, filter) &&
        (!q ||
          c.name.toLowerCase().includes(q) ||
          c.aliases.some((a) => a.toLowerCase().includes(q))),
    );
    return sortCompanies(list, sort);
  }, [companies, query, filter, sort]);

  async function importCompass() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await api.importCompass();
      await load();
      setNotice(
        r.imported
          ? `Imported ${r.imported} ${r.imported === 1 ? "company" : "companies"} from Compass.`
          : "No Compass file found.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const following = companies?.filter((c) => c.tracked && !c.blacklisted).length ?? 0;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <PageHeader
        title="Companies"
        description={
          companies
            ? `${companies.length} companies · ${following} following`
            : "Loading…"
        }
        actions={
          <>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={importCompass}>
              Import from Compass
            </Button>
            <Button type="button" size="sm" onClick={() => setCreating(true)} disabled={!defaults}>
              <Plus />
              Track company
            </Button>
          </>
        }
      />
      <ErrorBanner message={error} />
      {notice ? (
        <div
          role="status"
          className="mb-4 rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm text-muted-foreground"
        >
          {notice}
        </div>
      ) : null}

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Filter companies"
          className="inline-flex max-w-full overflow-x-auto rounded-lg bg-muted p-0.5"
        >
          {COMPANY_FILTERS.map(({ id, label }) => {
            const active = filter === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(id)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors",
                  active
                    ? "bg-background text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                {companies ? (
                  <span className="text-muted-foreground/80 tabular-nums">{counts[id]}</span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search companies…"
              aria-label="Search companies"
              className="pl-8"
            />
          </div>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as CompanySort)}
            aria-label="Sort companies"
            className="h-8 shrink-0 rounded-lg border border-input bg-transparent px-2 text-sm dark:bg-input/30"
          >
            {COMPANY_SORTS.map(({ id, label }) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {companies ? (
        <CompanyList
          companies={visible}
          emptyAction={
            query || filter !== "all" ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      ) : (
        !error && <ListSkeleton />
      )}

      {defaults ? (
        <CompanySettingsDialog
          open={creating}
          onOpenChange={setCreating}
          company={null}
          defaults={defaults}
          onSaved={(c) => onOpenSlug(c.slug)}
        />
      ) : null}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-px overflow-hidden rounded-xl border border-border" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex items-center gap-3 bg-card/60 px-4 py-3.5">
          <div className="size-8 animate-pulse rounded-lg bg-muted" />
          <div className="h-3.5 w-40 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Detail                                                              */
/* ------------------------------------------------------------------ */

function CompanyDetailView({ slug, onBack }: { slug: string; onBack: () => void }) {
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .company(slug)
      .then((res) => !cancelled && setCompany(res.company))
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, [slug]);

  async function unblacklist() {
    if (!company) return;
    setBusy(true);
    try {
      const res = await api.blacklistCompany(company.slug, false);
      setCompany(res.company);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!company) {
    return (
      <div className="mx-auto w-full max-w-6xl">
        <Button type="button" variant="ghost" size="sm" onClick={onBack} className="mb-4">
          Companies
        </Button>
        <ErrorBanner message={error} />
        {!error ? <DetailSkeleton /> : null}
      </div>
    );
  }

  const usage = trackingUsage(company);
  const capReason =
    usage.lifetime.ratio >= 1
      ? `You've used all ${usage.lifetime.limit} lifetime applications.`
      : usage.period && usage.period.ratio >= 1
        ? `You've used ${usage.period.limit} applications in the last ${usage.period.days} days.`
        : null;

  return (
    <div className="mx-auto w-full max-w-6xl">
      <CompanyHeader
        company={company}
        onBack={onBack}
        onOpenSettings={() => setEditing(true)}
      />
      <ErrorBanner message={error} />

      {company.blacklisted ? (
        <Notice
          tone="danger"
          title="This company is blacklisted"
          action={
            <Button type="button" size="sm" variant="outline" disabled={busy} onClick={unblacklist}>
              Remove from blacklist
            </Button>
          }
        >
          It is not being followed and new applications are blocked.
        </Notice>
      ) : capReason ? (
        <Notice
          tone="warn"
          title="Application cap reached"
          action={
            <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
              Adjust limits
            </Button>
          }
        >
          {capReason}
        </Notice>
      ) : null}

      <CompanyStats company={company} />

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <CompanyJobs key={company.slug} jobs={company.jobs} />
        <aside className="space-y-4">
          <TrackingCard company={company} onEdit={() => setEditing(true)} />
          <ApplicationCalendar company={company} />
          <ActivityTimeline company={company} />
          <NotesCard notes={company.notes} onEdit={() => setEditing(true)} />
        </aside>
      </div>

      <CompanySettingsDialog
        open={editing}
        onOpenChange={setEditing}
        company={company}
        defaults={company.defaults}
        onSaved={setCompany}
      />
    </div>
  );
}

function Notice({
  tone,
  title,
  children,
  action,
}: {
  tone: "warn" | "danger";
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role="status"
      className={cn(
        "mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3",
        tone === "warn"
          ? "border-status-interview/30 bg-status-interview/8"
          : "border-destructive/30 bg-destructive/8",
      )}
    >
      <div className="min-w-0">
        <p className="text-sm font-medium">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{children}</p>
      </div>
      {action}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-5" aria-hidden>
      <div className="flex items-center gap-3.5">
        <div className="size-12 animate-pulse rounded-xl bg-muted" />
        <div className="h-5 w-48 animate-pulse rounded bg-muted" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted/70" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-xl bg-muted/50" />
    </div>
  );
}
