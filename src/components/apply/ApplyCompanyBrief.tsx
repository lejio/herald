import { useEffect, useState } from "react";
import { api, type CompanyDetail, type InboxJob } from "@/api";
import { ApplicationCalendar } from "@/components/company/CompanySidebar";
import { CompanyJobs } from "@/components/company/CompanyJobs";
import { CompanyStats } from "@/components/company/CompanyStats";
import { cn } from "@/lib/utils";
import { trackingUsage } from "@/lib/company";

function Skeleton() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading company">
      <div className="grid grid-cols-2 gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-muted/70" />
        ))}
      </div>
      <div className="h-36 animate-pulse rounded-xl bg-muted/50" />
      <div className="h-48 animate-pulse rounded-xl bg-muted/50" />
    </div>
  );
}

function Notice({
  tone,
  title,
  children,
}: {
  tone: "warn" | "danger";
  title: string;
  children: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-xl border px-3 py-2.5",
        tone === "warn"
          ? "border-status-interview/30 bg-status-interview/8"
          : "border-destructive/30 bg-destructive/8",
      )}
    >
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

export function ApplyCompanyBrief({ job }: { job: InboxJob }) {
  const [company, setCompany] = useState<CompanyDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const name = job.company?.trim() || "";

  useEffect(() => {
    let cancelled = false;
    setCompany(null);
    setError(null);

    if (!name) {
      setLoading(false);
      return;
    }

    setLoading(true);
    api
      .upsertCompany({ name, tracked: true })
      .then((res) => {
        if (!cancelled) setCompany(res.company);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [job.id, name]);

  if (!name) {
    return (
      <div className="space-y-2" data-testid="apply-company-brief">
        <p className="text-sm text-muted-foreground">No company listed for this job.</p>
      </div>
    );
  }

  if (!company) {
    return (
      <div className="space-y-3" data-testid="apply-company-brief">
        <p className="text-sm font-medium leading-snug">{name}</p>
        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {loading && !error ? <Skeleton /> : null}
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
    <div className="space-y-4" data-testid="apply-company-brief">
      <div>
        <p className="text-sm font-medium leading-snug">{company.name}</p>
        <p className="text-xs text-muted-foreground">
          {company.jobs.length} role{company.jobs.length === 1 ? "" : "s"} tracked
        </p>
      </div>

      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {company.blacklisted ? (
        <Notice tone="danger" title="This company is blacklisted">
          It is not being followed and new applications are blocked.
        </Notice>
      ) : capReason ? (
        <Notice tone="warn" title="Application cap reached">
          {capReason}
        </Notice>
      ) : null}

      <CompanyStats company={company} />
      <ApplicationCalendar company={company} />
      <CompanyJobs key={company.slug} jobs={company.jobs} />
    </div>
  );
}
