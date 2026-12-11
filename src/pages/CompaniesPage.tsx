import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api, type CompanySummary, type InboxJob } from "../api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export function CompaniesPage({
  slug,
  onOpenSlug,
  onClearSlug,
}: {
  slug?: string;
  onOpenSlug: (slug: string) => void;
  onClearSlug: () => void;
}) {
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [detail, setDetail] = useState<
    (CompanySummary & {
      jobs?: InboxJob[];
      history?: { at: string; to: string; role?: string }[];
      activity?: { weekStart: string; applied: number }[];
      evidence?: { silenceDays?: number | null; responsiveness?: string };
    }) | null
  >(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState("");

  async function refreshList() {
    const res = await api.companies(q);
    setCompanies(res.companies);
  }

  async function refreshDetail(s: string) {
    const res = await api.company(s);
    setDetail(res.company as typeof detail);
  }

  useEffect(() => {
    refreshList().catch((e) => setError(e.message));
  }, [q]);

  useEffect(() => {
    if (!slug) {
      setDetail(null);
      return;
    }
    refreshDetail(slug).catch((e) => setError(e.message));
  }, [slug]);

  async function onTrack(e: FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.upsertCompany({ name: newName.trim(), tracked: true });
      setNewName("");
      await refreshList();
      onOpenSlug(res.company.slug);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveDetail(patch: Record<string, unknown>) {
    if (!detail) return;
    setBusy(true);
    try {
      const res = await api.upsertCompany({
        name: detail.name,
        slug: detail.slug,
        website: detail.website,
        careersUrl: detail.careersUrl,
        notes: detail.notes,
        lifetimeLimit: detail.lifetimeLimit,
        periodLimit: detail.periodLimit,
        periodDays: detail.periodDays,
        tracked: detail.tracked,
        ...patch,
      });
      setDetail({ ...detail, ...res.company });
      await refreshList();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (slug && detail) {
    const maxBar = Math.max(1, ...(detail.activity || []).map((a) => a.applied));
    return (
      <>
        <PageHeader
          title={detail.name}
          description={
            detail.atLimit
              ? "At application cap"
              : `${detail.counts.lifetimeApplied} lifetime applications`
          }
          actions={
            <Button type="button" size="sm" variant="ghost" onClick={onClearSlug}>
              All companies
            </Button>
          }
        />
        <ErrorBanner message={error} />

        <div className="mb-6 grid gap-3 sm:grid-cols-4">
          {(
            [
              ["Inbox", detail.counts.inbox],
              ["Applied", detail.counts.applied],
              ["Interview", detail.counts.interview],
              ["Accepted", detail.counts.accepted],
            ] as const
          ).map(([label, n]) => (
            <div key={label} className="rounded-xl border border-border px-3 py-2">
              <p className="text-xs text-muted-foreground">{label}</p>
              <p className="text-lg font-medium">{n}</p>
            </div>
          ))}
        </div>

        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-border p-4">
            <h2 className="text-sm font-medium">Tracking</h2>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <Label>Lifetime cap</Label>
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={detail.lifetimeLimit}
                  onChange={(e) =>
                    setDetail({ ...detail, lifetimeLimit: Number(e.target.value) || 1 })
                  }
                  onBlur={() => saveDetail({ lifetimeLimit: detail.lifetimeLimit })}
                />
              </div>
              <div className="space-y-1">
                <Label>Period cap</Label>
                <Input
                  type="number"
                  min={0}
                  value={detail.periodLimit ?? ""}
                  placeholder="none"
                  onChange={(e) =>
                    setDetail({
                      ...detail,
                      periodLimit: e.target.value === "" ? null : Number(e.target.value),
                    })
                  }
                  onBlur={() =>
                    saveDetail({
                      periodLimit: detail.periodLimit,
                      periodDays: detail.periodDays,
                    })
                  }
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <Label>Period days</Label>
                <Input
                  type="number"
                  min={1}
                  value={detail.periodDays}
                  onChange={(e) =>
                    setDetail({ ...detail, periodDays: Number(e.target.value) || 30 })
                  }
                  onBlur={() => saveDetail({ periodDays: detail.periodDays })}
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label>Notes</Label>
              <Textarea
                value={detail.notes}
                onChange={(e) => setDetail({ ...detail, notes: e.target.value })}
                onBlur={() => saveDetail({ notes: detail.notes })}
              />
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  api
                    .blacklistCompany(detail.slug, !detail.blacklisted)
                    .then((r) => setDetail({ ...detail, ...r.company }))
                }
              >
                {detail.blacklisted ? "Unblacklist" : "Blacklist"}
              </Button>
            </div>
            {detail.evidence ? (
              <p className="text-xs text-muted-foreground">
                Evidence: {detail.evidence.responsiveness}
                {detail.evidence.silenceDays != null
                  ? ` · ${detail.evidence.silenceDays}d silence`
                  : ""}
              </p>
            ) : null}
          </div>

          <div className="rounded-xl border border-border p-4">
            <h2 className="mb-3 text-sm font-medium">12-week applications</h2>
            <div className="flex h-24 items-end gap-1">
              {(detail.activity || []).map((w) => (
                <div
                  key={w.weekStart}
                  title={`${w.weekStart}: ${w.applied}`}
                  className="flex-1 rounded-sm bg-muted-foreground/40"
                  style={{ height: `${Math.max(8, (w.applied / maxBar) * 100)}%` }}
                />
              ))}
            </div>
          </div>
        </div>

        <section className="mb-6">
          <h2 className="mb-2 text-sm font-medium">Jobs</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {(detail.jobs || []).map((j) => (
              <li key={j.url} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-20 shrink-0 text-xs text-muted-foreground">
                  {j.status}
                </span>
                <a
                  href={j.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 flex-1 truncate hover:underline"
                >
                  {j.role}
                </a>
              </li>
            ))}
            {(detail.jobs || []).length === 0 ? (
              <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                No jobs linked yet.
              </li>
            ) : null}
          </ul>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Companies"
        description="Track employers, caps, and application history."
        actions={
          <>
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search…"
              className="w-44"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                api
                  .importCompass()
                  .then((r) => {
                    setError(null);
                    return refreshList().then(() =>
                      setError(
                        r.imported
                          ? `Imported ${r.imported} from Compass`
                          : "No Compass file found",
                      ),
                    );
                  })
                  .catch((e) => setError(e.message))
              }
            >
              Import Compass
            </Button>
          </>
        }
      />
      <ErrorBanner message={error} />

      <form onSubmit={onTrack} className="mb-4 flex flex-wrap gap-2">
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Track a company…"
          className="max-w-xs"
        />
        <Button type="submit" size="sm" disabled={busy || !newName.trim()}>
          Track
        </Button>
      </form>

      <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
        {companies.map((c) => (
          <li key={c.slug}>
            <button
              type="button"
              className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40"
              onClick={() => onOpenSlug(c.slug)}
            >
              <CompanyLogo name={c.name} size={20} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{c.name}</p>
                <p className="text-xs text-muted-foreground">
                  {c.counts.lifetimeApplied}/{c.lifetimeLimit} applied
                  {c.periodLimit != null
                    ? ` · ${c.counts.periodApplied}/${c.periodLimit} in ${c.periodDays}d`
                    : ""}
                  {c.atLimit ? " · at limit" : ""}
                  {c.blacklisted ? " · blacklisted" : ""}
                </p>
              </div>
              <span className="text-xs text-muted-foreground">
                {c.counts.inbox} inbox
              </span>
            </button>
          </li>
        ))}
        {companies.length === 0 ? (
          <li className="px-3 py-10 text-center text-sm text-muted-foreground">
            No companies tracked yet.
          </li>
        ) : null}
      </ul>
    </>
  );
}
