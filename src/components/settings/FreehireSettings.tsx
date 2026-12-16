import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { api, type FreehireConflict, type FreehireSettings } from "@/api";
import { Field } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

const CAP_LABELS: { key: keyof FreehireSettings["capabilities"]; label: string; hint: string }[] = [
  {
    key: "jobSource",
    label: "Job source",
    hint: "Allow Discover scans against the freehire catalogue",
  },
  {
    key: "pullPipeline",
    label: "Pull pipeline",
    hint: "Import tracked jobs and stages from freehire",
  },
  {
    key: "pushPipeline",
    label: "Push pipeline",
    hint: "Update freehire stages/notes from Herald",
  },
  {
    key: "pullProfile",
    label: "Pull profile",
    hint: "Import skills, headline, and summary from Freehire",
  },
  {
    key: "pushProfile",
    label: "Push profile",
    hint: "Send skills, headline, and summary to Freehire",
  },
  {
    key: "pullCv",
    label: "Pull CV",
    hint: "Replace Herald master CV from a freehire base CV",
  },
  {
    key: "pushCv",
    label: "Push CV",
    hint: "Whole-CV push is unavailable. Freehire accepts individual CV edits linked to evidence.",
  },
];

export function FreehireSettings() {
  const [settings, setSettings] = useState<FreehireSettings | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<FreehireConflict[]>([]);

  const reload = useCallback(async () => {
    const [s, c] = await Promise.all([
      api.freehireSettings(),
      api.freehireConflicts(),
    ]);
    setSettings(s);
    setConflicts(c.conflicts || []);
  }, []);

  useEffect(() => {
    reload().catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [reload]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        enabled: settings.enabled,
        capabilities: settings.capabilities,
        searchDefaults: settings.searchDefaults,
      };
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      const next = await api.updateFreehireSettings(body);
      setSettings(next);
      setApiKey("");
      toast.success("freehire settings saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function testConnection() {
    setBusy(true);
    setError(null);
    try {
      const body = apiKey.trim() ? { apiKey: apiKey.trim() } : {};
      const result = await api.testFreehire(body);
      toast.success(
        result.me
          ? `Connected as ${String((result.me as { email?: string; username?: string }).email || (result.me as { username?: string }).username || "account")}`
          : "Connected",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function clearKey() {
    setBusy(true);
    try {
      const next = await api.updateFreehireSettings({ apiKey: "" });
      setSettings(next);
      setApiKey("");
      toast.success("API key removed");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function syncNow() {
    setSyncing(true);
    setError(null);
    try {
      const result = await api.syncFreehire();
      setConflicts(result.conflicts || []);
      await reload();
      const s = result.summary;
      toast.success(
        `Sync done: ${s.pulled} pulled, ${s.pushed} pushed, ${s.conflicts} conflicts`,
      );
      if (s.errors?.length) {
        setError(s.errors.slice(0, 3).join(" · "));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  }

  async function resolveConflict(
    id: number,
    choice: "local" | "remote" | "skip",
  ) {
    setBusy(true);
    setError(null);
    try {
      await api.resolveFreehireConflict(id, choice);
      toast.success(
        choice === "skip"
          ? "Conflict skipped"
          : choice === "local"
            ? "Kept Herald"
            : "Kept freehire",
      );
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (!settings) {
    if (error) return <p className="text-sm text-destructive" role="alert">{error}</p>;
    return <p className="text-sm text-muted-foreground">Loading…</p>;
  }

  const caps = settings.capabilities;
  const search = settings.searchDefaults;

  return (
    <div className="grid max-w-2xl gap-8">
      <form onSubmit={save} className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          Use freehire.me as a job source and sync pipeline, profile, and CV data.
          Create a personal API key at freehire.me/my/integrations/api-keys. The key
          stays on this device. Conflicts are never auto-resolved — they appear in
          Resolve below.
        </p>

        <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
          <div>
            <Label htmlFor="fh-enabled">Enabled</Label>
            <p className="text-[11px] text-muted-foreground">Master switch for sync</p>
          </div>
          <Switch
            id="fh-enabled"
            checked={settings.enabled}
            onCheckedChange={(enabled) => setSettings({ ...settings, enabled })}
          />
        </div>

        <Field
          label={`API key${settings.hasKey ? " (saved)" : ""}`}
          htmlFor="fh-key"
        >
          <Input
            id="fh-key"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={settings.hasKey ? "••••••••" : "fhk_…"}
            autoComplete="off"
          />
        </Field>

        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={busy}>
            Save
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => testConnection()}
          >
            Test connection
          </Button>
          {settings.hasKey ? (
            <Button
              type="button"
              variant="ghost"
              disabled={busy}
              onClick={() => clearKey()}
            >
              Remove key
            </Button>
          ) : null}
        </div>
      </form>

      <section className="grid gap-3">
        <h3 className="text-sm font-semibold">Capabilities</h3>
        {CAP_LABELS.map((cap) => (
          <div
            key={cap.key}
            className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
          >
            <div>
              <Label htmlFor={`fh-cap-${cap.key}`}>{cap.label}</Label>
              <p className="text-[11px] text-muted-foreground">{cap.hint}</p>
            </div>
            <Switch
              id={`fh-cap-${cap.key}`}
              disabled={cap.key === "pushCv"}
              checked={Boolean(caps[cap.key])}
              onCheckedChange={(v) =>
                setSettings({
                  ...settings,
                  capabilities: { ...caps, [cap.key]: v },
                })
              }
            />
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const next = await api.updateFreehireSettings({
                capabilities: settings.capabilities,
              });
              setSettings(next);
              toast.success("Capabilities saved");
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          Save capabilities
        </Button>
      </section>

      <section className="grid gap-3">
        <h3 className="text-sm font-semibold">Job source defaults</h3>
        <p className="text-xs text-muted-foreground">
          Used when a Discover freehire scan omits a filter.
        </p>
        <Field label="Query" htmlFor="fh-q">
          <Input
            id="fh-q"
            value={search.q}
            onChange={(e) =>
              setSettings({
                ...settings,
                searchDefaults: { ...search, q: e.target.value },
              })
            }
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Countries" htmlFor="fh-countries">
            <Input
              id="fh-countries"
              value={search.countries}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  searchDefaults: { ...search, countries: e.target.value },
                })
              }
              placeholder="US,DE"
            />
          </Field>
          <Field label="Work mode" htmlFor="fh-mode">
            <Input
              id="fh-mode"
              value={search.work_mode}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  searchDefaults: { ...search, work_mode: e.target.value },
                })
              }
              placeholder="remote"
            />
          </Field>
          <Field label="Seniority" htmlFor="fh-seniority">
            <Input
              id="fh-seniority"
              value={search.seniority}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  searchDefaults: { ...search, seniority: e.target.value },
                })
              }
              placeholder="senior"
            />
          </Field>
          <Field label="Posted within (days)" htmlFor="fh-days">
            <Input
              id="fh-days"
              type="number"
              min={1}
              max={90}
              value={search.posted_within_days}
              onChange={(e) =>
                setSettings({
                  ...settings,
                  searchDefaults: {
                    ...search,
                    posted_within_days: Number(e.target.value) || 14,
                  },
                })
              }
            />
          </Field>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const next = await api.updateFreehireSettings({
                searchDefaults: settings.searchDefaults,
              });
              setSettings(next);
              toast.success("Search defaults saved");
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          Save defaults
        </Button>
      </section>

      <section className="grid gap-3">
        <h3 className="text-sm font-semibold">Sync</h3>
        <p className="text-xs text-muted-foreground">
          Manual only for now. When both sides changed the same field, the change
          is parked in Resolve instead of overwriting.
        </p>
        {settings.lastSyncAt ? (
          <p className="text-xs text-muted-foreground">
            Last sync: {new Date(settings.lastSyncAt).toLocaleString()}
            {settings.lastSyncSummary
              ? ` · pulled ${String((settings.lastSyncSummary as { pulled?: number }).pulled ?? 0)}, pushed ${String((settings.lastSyncSummary as { pushed?: number }).pushed ?? 0)}, conflicts ${String((settings.lastSyncSummary as { conflicts?: number }).conflicts ?? 0)}`
              : ""}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">No sync yet.</p>
        )}
        <div>
          <Button
            type="button"
            disabled={busy || syncing || !settings.hasKey || !settings.enabled}
            onClick={() => syncNow()}
          >
            {syncing ? "Syncing…" : "Sync now"}
          </Button>
        </div>
      </section>

      <section className="grid gap-3">
        <h3 className="text-sm font-semibold">Resolve</h3>
        {conflicts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No open conflicts.</p>
        ) : (
          <ul className="space-y-3">
            {conflicts.map((c) => (
              <li
                key={c.id}
                className="rounded-xl border border-border bg-card px-4 py-3 text-sm"
              >
                <div className="font-medium">
                  {c.entityType}
                  {c.field ? ` · ${c.field}` : ""}
                  {c.remoteId ? ` · ${c.remoteId}` : ""}
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <pre className="overflow-auto rounded-lg bg-muted/50 p-2 text-[11px]">
                    Herald:{" "}
                    {JSON.stringify(c.localValue, null, 2)}
                  </pre>
                  <pre className="overflow-auto rounded-lg bg-muted/50 p-2 text-[11px]">
                    freehire:{" "}
                    {JSON.stringify(c.remoteValue, null, 2)}
                  </pre>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    type="button"
                    disabled={busy}
                    onClick={() => resolveConflict(c.id, "local")}
                  >
                    {c.entityType === "cv" ? "Keep Herald copy" : "Use Herald"}
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => resolveConflict(c.id, "remote")}
                  >
                    Use freehire
                  </Button>
                  <Button
                    size="sm"
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => resolveConflict(c.id, "skip")}
                  >
                    Skip
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
