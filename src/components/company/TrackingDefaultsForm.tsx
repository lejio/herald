import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { api, type TrackingDefaults } from "@/api";
import { Button } from "@/components/ui/button";
import {
  formatTracking,
  parseTrackingFields,
  toFieldValues,
  type TrackingFieldValues,
} from "@/lib/company";
import { TrackingFields } from "./TrackingFields";

/**
 * Global application-tracking preference. Companies follow these limits
 * unless they are given their own on the company page.
 */
export function TrackingDefaultsForm() {
  const [saved, setSaved] = useState<TrackingDefaults | null>(null);
  const [values, setValues] = useState<TrackingFieldValues | null>(null);
  const [customCount, setCustomCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.trackingDefaults(), api.companies()])
      .then(([t, c]) => {
        if (cancelled) return;
        setSaved(t.tracking);
        setValues(toFieldValues(t.tracking));
        setCustomCount(c.companies.filter((x) => !x.useDefaults).length);
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      cancelled = true;
    };
  }, []);

  const parsed = useMemo(() => (values ? parseTrackingFields(values) : null), [values]);
  const dirty =
    !!saved &&
    !!parsed?.ok &&
    (parsed.value.lifetimeLimit !== saved.lifetimeLimit ||
      parsed.value.periodLimit !== saved.periodLimit ||
      parsed.value.periodDays !== saved.periodDays);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!parsed) return;
    if (!parsed.ok) return setError(parsed.error);
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateTrackingDefaults(parsed.value);
      setSaved(res.tracking);
      setValues(toFieldValues(res.tracking));
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="max-w-xl space-y-4">
      {values ? (
        <TrackingFields
          idPrefix="default"
          values={values}
          onChange={(next) => {
            setValues(next);
            setJustSaved(false);
            setError(null);
          }}
          disabled={busy}
        />
      ) : (
        <div className="h-[72px] animate-pulse rounded-lg bg-muted/60" aria-hidden />
      )}

      <p className="text-xs text-muted-foreground">
        {saved ? (
          <>
            Currently <span className="text-foreground">{formatTracking(saved)}</span>.{" "}
          </>
        ) : null}
        {customCount != null
          ? customCount === 0
            ? "Every company follows this default."
            : `${customCount} ${customCount === 1 ? "company uses" : "companies use"} custom limits and won't change.`
          : null}
      </p>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <div className="flex items-center gap-3">
        <Button type="submit" size="sm" disabled={busy || !dirty}>
          {busy ? "Saving…" : "Save default"}
        </Button>
        {justSaved ? (
          <span role="status" className="text-xs text-muted-foreground">
            Saved
          </span>
        ) : null}
      </div>
    </form>
  );
}
