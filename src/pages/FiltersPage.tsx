import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  api,
  LocationFilter,
  PortalsResponse,
  SalaryFilter,
  TitleFilter,
} from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { TagInput } from "@/components/TagInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function FiltersPage() {
  const [data, setData] = useState<PortalsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({
    positive: [] as string[],
    negative: [] as string[],
    allow: [] as string[],
    always_allow: [] as string[],
    salaryMin: "",
    maxAge: "",
  });

  async function refresh() {
    setError(null);
    const next = await api.portals();
    setData(next);
    setDraft({
      positive: [...(next.title_filter?.positive || [])],
      negative: [...(next.title_filter?.negative || [])],
      allow: [...(next.location_filter?.allow || [])],
      always_allow: [...(next.location_filter?.always_allow || [])],
      salaryMin:
        next.salary_filter?.min != null ? String(next.salary_filter.min) : "",
      maxAge:
        next.max_posting_age_days != null
          ? String(next.max_posting_age_days)
          : "",
    });
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const title_filter: TitleFilter = {
        ...(data?.title_filter || {}),
        positive: draft.positive,
        negative: draft.negative,
      };
      const location_filter: LocationFilter = {
        ...(data?.location_filter || {}),
        allow: draft.allow,
        always_allow: draft.always_allow,
      };
      const salary_filter: SalaryFilter = {
        ...(data?.salary_filter || {}),
        min: draft.salaryMin ? Number(draft.salaryMin) : 0,
        currency: data?.salary_filter?.currency || "USD",
      };
      const max_posting_age_days = draft.maxAge ? Number(draft.maxAge) : null;
      setData(
        await api.updateFilters({
          title_filter,
          location_filter,
          salary_filter,
          max_posting_age_days,
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Filters"
        description="Title, location, and salary rules applied to every scan."
      />
      <ErrorBanner message={error} />

      <form onSubmit={save} className="space-y-6">
        <section className="space-y-3">
          <h2 className="text-sm font-medium">Job titles</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pos">Must match</Label>
              <TagInput
                id="pos"
                values={draft.positive}
                onChange={(positive) => setDraft((d) => ({ ...d, positive }))}
                placeholder="e.g. Software Engineer"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="neg">Exclude</Label>
              <TagInput
                id="neg"
                values={draft.negative}
                onChange={(negative) => setDraft((d) => ({ ...d, negative }))}
                placeholder="e.g. Intern"
              />
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-medium">Location</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="allow">Allow</Label>
              <TagInput
                id="allow"
                values={draft.allow}
                onChange={(allow) => setDraft((d) => ({ ...d, allow }))}
                placeholder="e.g. Remote, New York"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="always">Always allow</Label>
              <TagInput
                id="always"
                values={draft.always_allow}
                onChange={(always_allow) =>
                  setDraft((d) => ({ ...d, always_allow }))
                }
                placeholder="e.g. United States"
              />
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-sm font-medium">Thresholds</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="sal">Salary min (USD)</Label>
              <Input
                id="sal"
                type="number"
                min={0}
                value={draft.salaryMin}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, salaryMin: e.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="age">Max posting age (days)</Label>
              <Input
                id="age"
                type="number"
                min={0}
                value={draft.maxAge}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, maxAge: e.target.value }))
                }
              />
            </div>
          </div>
        </section>

        <Button type="submit" size="sm" disabled={busy}>
          Save filters
        </Button>
      </form>
    </>
  );
}
