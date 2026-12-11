import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api } from "@/api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { ResumeSettings } from "@/components/ResumeSettings";
import { TrackingDefaultsForm } from "@/components/company/TrackingDefaultsForm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { THEME_OPTIONS, type Theme } from "@/lib/theme";

type Props = {
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  onRedoSetup: () => void;
};

export function SettingsPage({ theme, onThemeChange, onRedoSetup }: Props) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paths, setPaths] = useState<{
    dataRoot: string;
    db?: string;
    codeRoot?: string;
  } | null>(null);
  const [provider, setProvider] = useState("chatgpt");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [yieldInfo, setYieldInfo] = useState<string>("");

  useEffect(() => {
    Promise.all([
      api.health(),
      api.aiSettings().catch(() => null),
      api.scanYield().catch(() => null),
    ])
      .then(([h, ai, yieldRes]) => {
        setPaths({
          dataRoot: h.dataRoot,
          db: h.db || h.database?.path,
          codeRoot: h.codeRoot,
        });
        if (ai) {
          setProvider(ai.provider || "chatgpt");
          setModel(ai.model || "gpt-4.1-mini");
          setBaseUrl(ai.baseUrl || "https://api.openai.com/v1");
          setHasKey(Boolean(ai.hasKey));
        }
        if (yieldRes) {
          setYieldInfo(
            `Inbox ${yieldRes.inboxCount} · history ${yieldRes.historyCount} · ${yieldRes.runs.length} recent runs`,
          );
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  async function saveAi(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { provider, model, baseUrl };
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      const res = await api.updateAiSettings(body);
      setHasKey(Boolean(res.apiKey) || hasKey || Boolean(apiKey.trim()));
      setApiKey("");
      setError("AI settings saved (ChatGPT / Codex only).");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function redoSetup() {
    setBusy(true);
    setError(null);
    try {
      await api.resetOnboarding();
      onRedoSetup();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description="This app runs entirely on your machine. There is no cloud account."
      />
      <ErrorBanner message={error} />

      <section className="space-y-3">
        <h2 className="text-sm font-medium">Appearance</h2>
        <p className="text-sm text-muted-foreground">
          Choose light, dark, or match your system setting.
        </p>
        <div
          className="inline-flex rounded-lg border border-border p-0.5"
          role="group"
          aria-label="Appearance"
        >
          {THEME_OPTIONS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => onThemeChange(value)}
              aria-pressed={theme === value}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors",
                theme === value
                  ? "bg-muted text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="mt-10 space-y-3 border-t border-border pt-6">
        <h2 className="text-sm font-medium">Application tracking</h2>
        <p className="max-w-xl text-sm text-muted-foreground">
          How many times you apply to a single company. Every company follows
          these limits unless you change them in its own settings.
        </p>
        <TrackingDefaultsForm />
      </section>

      <section className="mt-10 space-y-3 border-t border-border pt-6">
        <h2 className="text-sm font-medium">Resume</h2>
        <p className="max-w-xl text-sm text-muted-foreground">
          Stays on this machine. The apply panel attaches it to a form's file
          upload when you press Attach resume.
        </p>
        <ResumeSettings />
      </section>

      <section className="mt-10 space-y-3 border-t border-border pt-6">
        <h2 className="text-sm font-medium">Local data</h2>
        <dl className="space-y-2 font-mono text-xs text-muted-foreground">
          <div>
            <dt className="text-[10px] uppercase tracking-wide">Data root</dt>
            <dd className="mt-0.5 break-all text-foreground">
              {paths?.dataRoot || "…"}
            </dd>
          </div>
          {paths?.db ? (
            <div>
              <dt className="text-[10px] uppercase tracking-wide">Database</dt>
              <dd className="mt-0.5 break-all text-foreground">{paths.db}</dd>
            </div>
          ) : null}
          {paths?.codeRoot ? (
            <div>
              <dt className="text-[10px] uppercase tracking-wide">
                Scanner code
              </dt>
              <dd className="mt-0.5 break-all text-foreground">
                {paths.codeRoot}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section className="mt-10 space-y-3 border-t border-border pt-6">
        <h2 className="text-sm font-medium">AI (ChatGPT / Codex)</h2>
        <p className="text-sm text-muted-foreground">
          Used for job evaluation later in the pipeline. No other providers.
        </p>
        <form onSubmit={saveAi} className="grid max-w-lg gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="ai-provider">Provider</Label>
            <select
              id="ai-provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
            >
              <option value="chatgpt">ChatGPT API</option>
              <option value="codex">Codex CLI</option>
            </select>
          </div>
          {provider === "chatgpt" ? (
            <>
              <div className="space-y-1.5">
                <Label htmlFor="ai-model">Model</Label>
                <Input
                  id="ai-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-url">Base URL</Label>
                <Input
                  id="ai-url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ai-key">
                  API key{hasKey ? " (saved)" : ""}
                </Label>
                <Input
                  id="ai-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={hasKey ? "••••••••" : "sk-…"}
                />
              </div>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">
              Requires <code className="font-mono">codex</code> on PATH.
            </p>
          )}
          <Button type="submit" size="sm" disabled={busy}>
            Save AI settings
          </Button>
        </form>
      </section>

      <section className="mt-10 space-y-3 border-t border-border pt-6">
        <h2 className="text-sm font-medium">Scan yield</h2>
        <p className="text-sm text-muted-foreground">
          {yieldInfo || "No scan stats yet."}
        </p>
      </section>

      <section className="mt-10 space-y-3 border-t border-border pt-6">
        <h2 className="text-sm font-medium">Setup</h2>
        <p className="text-sm text-muted-foreground">
          Re-run the first-time wizard. Your profile is kept; you can update
          filters and re-import portals during setup.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={redoSetup}
        >
          {busy ? "Opening…" : "Redo setup"}
        </Button>
      </section>
    </>
  );
}
