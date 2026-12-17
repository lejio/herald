import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { api, type BackupRestore, type EnvCheck } from "@/api";
import { PageHeader } from "@/components/PageHeader";
import { AiSettings } from "@/components/settings/AiSettings";
import { AppearanceSettings } from "@/components/settings/AppearanceSettings";
import { DataSettings } from "@/components/settings/DataSettings";
import { FreehireSettings } from "@/components/settings/FreehireSettings";
import { HelpSettings } from "@/components/settings/HelpSettings";
import { StorageSettings } from "@/components/settings/StorageSettings";
import { TrackingDefaultsForm } from "@/components/company/TrackingDefaultsForm";
import { Segmented } from "@/components/ui/segmented";
import { revealPath } from "@/lib/native";
import { Button } from "@/components/ui/button";
import type { SettingsSection } from "@/lib/routing";

const SECTIONS: { id: SettingsSection; label: string; title: string; description: string }[] = [
  { id: "general", label: "General", title: "General", description: "Where Herald keeps your data." },
  { id: "appearance", label: "Appearance", title: "Appearance", description: "Make it look and feel the way you like." },
  { id: "storage", label: "Storage", title: "Storage", description: "See what's using space and clean it up." },
  { id: "ai", label: "AI", title: "AI", description: "Codex CLI or ChatGPT API for evaluation and Apply drafts." },
  { id: "freehire", label: "freehire", title: "freehire.me", description: "Job source and sync for pipeline, profile, and CV." },
  { id: "tracking", label: "Tracking limits", title: "Application limits", description: "How many times you'll apply to a single company." },
  { id: "help", label: "Help & tours", title: "Help and tours", description: "Replay the guided tours." },
  { id: "data", label: "Data & reset", title: "Data and reset", description: "Back up or restore your data, redo setup, or start over." },
];

type Props = {
  part: SettingsSection;
  onPartChange: (part: SettingsSection) => void;
  onRedoSetup: () => void;
  onReset: () => void;
  onRestored: (result: BackupRestore) => void;
};

function EnvironmentList({ checks }: { checks: EnvCheck[] }) {
  return (
    <ul className="space-y-2">
      {checks.map((c) => (
        <li
          key={c.id}
          className="flex items-start gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm"
        >
          {c.ok ? (
            <Check className="mt-0.5 size-4 shrink-0 text-status-accepted" />
          ) : (
            <X className="mt-0.5 size-4 shrink-0 text-destructive" />
          )}
          <span className="min-w-0 flex-1">
            <span className="font-medium">{c.label}</span>
            <span className="mt-0.5 block text-muted-foreground">{c.detail}</span>
            {!c.ok && c.installUrl ? (
              <a
                className="mt-1 inline-block text-primary underline-offset-2 hover:underline"
                href={c.installUrl}
                target="_blank"
                rel="noreferrer"
              >
                Install
              </a>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function General() {
  const [info, setInfo] = useState<{
    dataRoot: string;
    db?: string;
    codeRoot?: string;
    product?: string;
    version?: string;
  } | null>(null);
  const [checks, setChecks] = useState<EnvCheck[]>([]);
  const [yieldInfo, setYieldInfo] = useState("");
  const [developerMode, setDeveloperMode] = useState(false);
  const [developerBusy, setDeveloperBusy] = useState(false);
  useEffect(() => {
    Promise.all([
      api.health().catch(() => null),
      api.environment().catch(() => null),
      api.scanYield().catch(() => null),
    ]).then(([h, env, y]) => {
      if (h) {
        setInfo({
          dataRoot: h.dataRoot,
          db: h.db || h.database?.path,
          codeRoot: h.codeRoot,
          product: h.product || "Herald",
          version: h.version || "0.1.1",
        });
        if (h.environment?.checks) setChecks(h.environment.checks);
      }
      if (env?.checks) setChecks(env.checks);
      if (y) {
        setYieldInfo(`${y.inboxCount} in inbox · ${y.historyCount} jobs seen · ${y.runs.length} recent scans`);
      }
    });
    api.developerSettings().then((s) => setDeveloperMode(s.enabled)).catch(() => {});
  }, []);
  const rows: [string, string | undefined][] = [
    ["About", info ? `${info.product || "Herald"} ${info.version || "0.1.1"}` : undefined],
    ["Herald data", info?.dataRoot],
    ["Database", info?.db],
    ["Scanner code", info?.codeRoot],
  ];
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Herald runs entirely on this computer. There is no cloud account and nothing is uploaded.
      </p>
      <dl className="divide-y divide-border rounded-2xl border border-border bg-card">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <dt className="w-32 shrink-0 text-sm text-muted-foreground">{label}</dt>
            <dd className="min-w-0 flex-1 break-all font-mono text-xs">{value || "…"}</dd>
            {label === "Herald data" && value ? (
              <Button size="sm" variant="ghost" onClick={() => void revealPath(value)}>
                Show in Finder
              </Button>
            ) : null}
          </div>
        ))}
      </dl>
      {yieldInfo ? <p className="text-sm text-muted-foreground">{yieldInfo}</p> : null}
      <div className="rounded-2xl border border-border bg-card px-4 py-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-primary"
            checked={developerMode}
            disabled={developerBusy}
            onChange={(e) => {
              const enabled = e.target.checked;
              setDeveloperMode(enabled);
              setDeveloperBusy(true);
              void api.updateDeveloperSettings(enabled).finally(() => setDeveloperBusy(false));
            }}
          />
          <span>
            <span className="block text-sm font-medium">Enable developer mode</span>
            <span className="mt-0.5 block text-sm text-muted-foreground">
              Show advanced AI prompts, per-task models, and control exactly which context is shared with AI.
            </span>
          </span>
        </label>
      </div>
      <div>
        <h3 className="mb-3 text-sm font-semibold tracking-tight">Environment</h3>
        {checks.length ? (
          <EnvironmentList checks={checks} />
        ) : (
          <p className="text-sm text-muted-foreground">Checking…</p>
        )}
      </div>
    </div>
  );
}

export function SettingsPage({ part, onPartChange, onRedoSetup, onReset, onRestored }: Props) {
  const active = SECTIONS.find((s) => s.id === part) ?? SECTIONS[0];
  return (
    <>
      <PageHeader eyebrow="App" title="Settings" description="Preferences for the app itself. Your job details live in Profile." />
      <div className="mb-6">
        <Segmented
          ariaLabel="Settings sections"
          value={active.id}
          onChange={onPartChange}
          items={SECTIONS.map((s) => ({ id: s.id, label: s.label }))}
        />
      </div>
      <div className="surface p-5 sm:p-7">
        <h2 className="text-lg font-semibold tracking-tight">{active.title}</h2>
        <p className="mb-6 text-sm text-muted-foreground">{active.description}</p>
        {active.id === "general" && <General />}
        {active.id === "appearance" && <AppearanceSettings />}
        {active.id === "storage" && <StorageSettings />}
        {active.id === "ai" && <AiSettings />}
        {active.id === "freehire" && <FreehireSettings />}
        {active.id === "tracking" && <TrackingDefaultsForm />}
        {active.id === "help" && <HelpSettings />}
        {active.id === "data" && <DataSettings onRedoSetup={onRedoSetup} onReset={onReset} onRestored={onRestored} />}
      </div>
    </>
  );
}
