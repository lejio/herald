import { useEffect, useRef, useState } from "react";
import { Banknote, Clock, MapPin, Search, Ban } from "lucide-react";
import { api, type PortalsResponse } from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { SaveBadge } from "@/components/SaveBadge";
import { TagInput } from "@/components/TagInput";
import { Field, FormGrid, Section, TextField } from "@/components/form-kit";
import { useAutosave } from "@/hooks/useAutosave";
import { useDataChanged } from "@/lib/data-events";

type Draft = {
  positive: string[];
  negative: string[];
  seniority: string[];
  allow: string[];
  alwaysAllow: string[];
  block: string[];
  salaryMin: string;
  maxAge: string;
};

const EMPTY: Draft = {
  positive: [],
  negative: [],
  seniority: [],
  allow: [],
  alwaysAllow: [],
  block: [],
  salaryMin: "",
  maxAge: "",
};

const SENIORITY_SUGGESTIONS = ["Senior", "Staff", "Principal", "Lead", "Junior", "Entry level"];
const LOCATION_SUGGESTIONS = ["Remote", "Hybrid", "United States", "Europe", "Canada"];

function fromServer(next: PortalsResponse): Draft {
  return {
    positive: [...(next.title_filter?.positive || [])],
    negative: [...(next.title_filter?.negative || [])],
    seniority: [...(next.title_filter?.seniority_boost || [])],
    allow: [...(next.location_filter?.allow || [])],
    alwaysAllow: [...(next.location_filter?.always_allow || [])],
    block: [...(next.location_filter?.block || [])],
    salaryMin: next.salary_filter?.min ? String(next.salary_filter.min) : "",
    maxAge: next.max_posting_age_days != null ? String(next.max_posting_age_days) : "",
  };
}

function Suggestions({
  options,
  values,
  onAdd,
}: {
  options: string[];
  values: string[];
  onAdd: (v: string) => void;
}) {
  const lower = new Set(values.map((v) => v.toLowerCase()));
  const left = options.filter((o) => !lower.has(o.toLowerCase()));
  if (!left.length) return null;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground">Quick add</span>
      {left.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onAdd(o)}
          className="rounded-full border border-dashed border-input px-2.5 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary hover:text-foreground"
        >
          + {o}
        </button>
      ))}
    </div>
  );
}

/**
 * What to look for. Every scan applies these rules; they save as you type.
 */
export function PreferencesPage() {
  const [data, setData] = useState<PortalsResponse | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const dataRef = useRef<PortalsResponse | null>(null);

  const { status, error: saveError, schedule, cancel } = useAutosave<Draft>(async (value) => {
    const base = dataRef.current;
    const next = await api.updateFilters({
      title_filter: {
        ...(base?.title_filter || {}),
        positive: value.positive,
        negative: value.negative,
        seniority_boost: value.seniority,
      },
      location_filter: {
        ...(base?.location_filter || {}),
        allow: value.allow,
        always_allow: value.alwaysAllow,
        block: value.block,
      },
      salary_filter: {
        ...(base?.salary_filter || {}),
        min: value.salaryMin ? Number(value.salaryMin) : 0,
        currency: base?.salary_filter?.currency || "USD",
      },
      max_posting_age_days: value.maxAge ? Number(value.maxAge) : null,
    });
    dataRef.current = next;
    setData(next);
  });

  useEffect(() => {
    let cancelled = false;
    api
      .portals()
      .then((next) => {
        if (cancelled) return;
        dataRef.current = next;
        setData(next);
        setDraft(fromServer(next));
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  // The assistant (or anything else) changed preferences: show them live and
  // drop any queued edit that would overwrite them with stale values.
  useDataChanged("preferences", () => {
    cancel();
    api
      .portals()
      .then((next) => {
        dataRef.current = next;
        setData(next);
        setDraft(fromServer(next));
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  });

  function update(patch: Partial<Draft>) {
    setDraft((d) => {
      const next = { ...d, ...patch };
      schedule(next);
      return next;
    });
  }

  const ready = data != null;

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Preferences"
        title="What you're looking for"
        description="Scans only keep jobs that fit these rules. Tune them any time."
        actions={<SaveBadge status={status} error={saveError} />}
      />
      <ErrorBanner message={error} />

      <div className="space-y-5" aria-busy={!ready}>
        <Section
          title="Job titles"
          icon={<Search className="size-[18px]" />}
          description="A title must contain one of these words, and none of the excluded ones."
        >
          <FormGrid cols={2}>
            <Field label="Must match" htmlFor="pref-pos" hint="Any of these. Leave empty to allow all.">
              <TagInput
                id="pref-pos"
                values={draft.positive}
                onChange={(positive) => update({ positive })}
                placeholder="e.g. Software Engineer"
                disabled={!ready}
              />
            </Field>
            <Field label="Exclude" htmlFor="pref-neg" hint="Skip titles containing these.">
              <TagInput
                id="pref-neg"
                values={draft.negative}
                onChange={(negative) => update({ negative })}
                placeholder="e.g. Intern, Sales"
                disabled={!ready}
              />
            </Field>
          </FormGrid>
          <Field
            className="mt-4"
            label="Seniority"
            htmlFor="pref-sen"
            hint="Titles with these words are ranked higher."
          >
            <TagInput
              id="pref-sen"
              values={draft.seniority}
              onChange={(seniority) => update({ seniority })}
              placeholder="e.g. Senior"
              disabled={!ready}
            />
            <Suggestions
              options={SENIORITY_SUGGESTIONS}
              values={draft.seniority}
              onAdd={(v) => update({ seniority: [...draft.seniority, v] })}
            />
          </Field>
        </Section>

        <Section
          title="Locations"
          icon={<MapPin className="size-[18px]" />}
          description="Where you'd work. Remote counts as a location."
        >
          <FormGrid cols={2}>
            <Field label="Allow" htmlFor="pref-allow">
              <TagInput
                id="pref-allow"
                values={draft.allow}
                onChange={(allow) => update({ allow })}
                placeholder="e.g. Remote, New York"
                disabled={!ready}
              />
              <Suggestions
                options={LOCATION_SUGGESTIONS}
                values={draft.allow}
                onAdd={(v) => update({ allow: [...draft.allow, v] })}
              />
            </Field>
            <Field
              label="Always allow"
              htmlFor="pref-always"
              hint="Matches here win over everything else."
            >
              <TagInput
                id="pref-always"
                values={draft.alwaysAllow}
                onChange={(alwaysAllow) => update({ alwaysAllow })}
                placeholder="e.g. United States"
                disabled={!ready}
              />
            </Field>
          </FormGrid>
          <Field
            className="mt-4"
            label="Never show"
            htmlFor="pref-block"
            hint="Locations you can't or won't work from."
          >
            <TagInput
              id="pref-block"
              values={draft.block}
              onChange={(block) => update({ block })}
              placeholder="e.g. India"
              disabled={!ready}
            />
          </Field>
        </Section>

        <Section
          title="Pay and freshness"
          icon={<Banknote className="size-[18px]" />}
          description="Cut out low-paying and stale postings."
        >
          <FormGrid cols={2}>
            <TextField
              label="Minimum salary (USD / year)"
              type="number"
              min={0}
              value={draft.salaryMin}
              onChange={(salaryMin) => update({ salaryMin })}
              hint="Jobs without a listed salary are kept."
              disabled={!ready}
            />
            <TextField
              label="Max posting age (days)"
              type="number"
              min={0}
              value={draft.maxAge}
              onChange={(maxAge) => update({ maxAge })}
              hint="Ignore postings older than this."
              disabled={!ready}
            />
          </FormGrid>
        </Section>

        <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
          <Clock className="size-3.5" />
          Changes apply to your next scan. Jobs already in your pipeline stay.
          <Ban className="ml-2 size-3.5" />
          Blocked companies are managed in Sources.
        </p>
      </div>
    </div>
  );
}
