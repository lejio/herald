import { useEffect, useState } from "react";
import { api } from "@/api";
import { PageHeader } from "@/components/PageHeader";
import { AiSettings } from "@/components/settings/AiSettings";
import { AppearanceSettings } from "@/components/settings/AppearanceSettings";
import { DataSettings } from "@/components/settings/DataSettings";
import { HelpSettings } from "@/components/settings/HelpSettings";
import { StorageSettings } from "@/components/settings/StorageSettings";
import { TrackingDefaultsForm } from "@/components/company/TrackingDefaultsForm";
import { Segmented } from "@/components/ui/segmented";
import { revealPath } from "@/lib/native";
import { Button } from "@/components/ui/button";
import type { SettingsSection } from "@/lib/routing";

const SECTIONS: { id: SettingsSection; label: string; title: string; description: string }[] = [
  { id: "general", label: "General", title: "General", description: "Where Project X keeps your data." },
  { id: "appearance", label: "Appearance", title: "Appearance", description: "Make it look and feel the way you like." },
  { id: "storage", label: "Storage", title: "Storage", description: "See what's using space and clean it up." },
  { id: "ai", label: "AI", title: "AI evaluation", description: "Optional. Scores jobs against your profile." },
  { id: "tracking", label: "Tracking limits", title: "Application limits", description: "How many times you'll apply to a single company." },
  { id: "help", label: "Help & tours", title: "Help and tours", description: "Replay the guided tours." },
  { id: "data", label: "Data & reset", title: "Data and reset", description: "Export, redo setup, or start over." },
];

type Props = {
  part: SettingsSection;
  onPartChange: (part: SettingsSection) => void;
  onRedoSetup: () => void;
  onReset: () => void;
};

function General() {
  const [info, setInfo] = useState<{ dataRoot: string; db?: string; codeRoot?: string } | null>(null);
  const [yieldInfo, setYieldInfo] = useState("");
  useEffect(() => {
    Promise.all([api.health().catch(() => null), api.scanYield().catch(() => null)]).then(
      ([h, y]) => {
        if (h) setInfo({ dataRoot: h.dataRoot, db: h.db || h.database?.path, codeRoot: h.codeRoot });
        if (y) {
          setYieldInfo(`${y.inboxCount} in inbox · ${y.historyCount} jobs seen · ${y.runs.length} recent scans`);
        }
      },
    );
  }, []);
  const rows: [string, string | undefined][] = [
    ["Data folder", info?.dataRoot],
    ["Database", info?.db],
    ["Scanner code", info?.codeRoot],
  ];
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Project X runs entirely on this computer. There is no cloud account and nothing is uploaded.
      </p>
      <dl className="divide-y divide-border rounded-2xl border border-border bg-card">
        {rows.map(([label, value]) => (
          <div key={label} className="flex flex-wrap items-center gap-3 px-4 py-3">
            <dt className="w-32 shrink-0 text-sm text-muted-foreground">{label}</dt>
            <dd className="min-w-0 flex-1 break-all font-mono text-xs">{value || "…"}</dd>
            {label === "Data folder" && value ? (
              <Button size="sm" variant="ghost" onClick={() => void revealPath(value)}>
                Show in Finder
              </Button>
            ) : null}
          </div>
        ))}
      </dl>
      {yieldInfo ? <p className="text-sm text-muted-foreground">{yieldInfo}</p> : null}
    </div>
  );
}

export function SettingsPage({ part, onPartChange, onRedoSetup, onReset }: Props) {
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
        {active.id === "tracking" && <TrackingDefaultsForm />}
        {active.id === "help" && <HelpSettings />}
        {active.id === "data" && <DataSettings onRedoSetup={onRedoSetup} onReset={onReset} />}
      </div>
    </>
  );
}
