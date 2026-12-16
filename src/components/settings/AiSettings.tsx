import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { Field, selectClass } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";

type Provider = "chatgpt" | "codex";

export function AiSettings() {
  const [provider, setProvider] = useState<Provider>("chatgpt");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [codexModel, setCodexModel] = useState("");
  const [codexModels, setCodexModels] = useState<{ id: string; display: string }[]>([]);
  const [codexHint, setCodexHint] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .aiSettings()
      .then((ai) => {
        setProvider(ai.provider === "codex" ? "codex" : "chatgpt");
        setModel(ai.model || "gpt-4.1-mini");
        setCodexModel(ai.codexModel || "");
        setBaseUrl(ai.baseUrl || "https://api.openai.com/v1");
        setHasKey(Boolean(ai.hasKey));
        if (ai.baseUrl && ai.baseUrl !== "https://api.openai.com/v1") {
          setShowAdvanced(true);
        }
      })
      .catch(() => {});
    api
      .codexModels()
      .then((info) => {
        setCodexModels(info.models || []);
        if (!info.installed) {
          setCodexHint("Codex CLI was not found on PATH. Install Codex to use this option.");
        } else if (info.fallbackFrom && info.suggestedModel) {
          setCodexHint(
            `Codex is configured for ${info.fallbackFrom}, which this account cannot use. Herald will run ${info.suggestedModel} unless you pick another model.`,
          );
        } else {
          setCodexHint(null);
        }
      })
      .catch(() => {
        setCodexHint("Could not read the Codex model list. Evaluation and drafts can still use Codex CLI.");
      });
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        provider,
        model,
        baseUrl,
        codexModel,
      };
      if (apiKey.trim()) body.apiKey = apiKey.trim();
      await api.updateAiSettings(body);
      setHasKey(hasKey || Boolean(apiKey.trim()));
      setApiKey("");
      toast.success("AI settings saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="grid max-w-lg gap-4">
      <p className="text-sm text-muted-foreground">
        Choose Codex CLI or the ChatGPT API for job evaluation and Apply drafts. The assistant and
        CV import still use the API key. Your key stays on this device. It never sends your
        voluntary self-identification answers unless an application question asks for them.
      </p>
      <div className="space-y-1.5">
        <p className="text-[13px] font-medium">Provider</p>
        <Segmented<Provider>
          ariaLabel="AI provider"
          value={provider}
          onChange={setProvider}
          items={[
            { id: "chatgpt", label: "ChatGPT API" },
            { id: "codex", label: "Codex CLI" },
          ]}
        />
      </div>
      {provider === "codex" ? (
        <>
          <Field
            label="Codex model"
            htmlFor="ai-codex-model"
            hint="Leave blank to use your Codex config, or the first model this account can run."
          >
            <select
              id="ai-codex-model"
              value={codexModel}
              onChange={(e) => setCodexModel(e.target.value)}
              className={selectClass}
            >
              <option value="">Codex default</option>
              {codexModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display || m.id}
                </option>
              ))}
            </select>
          </Field>
          {codexHint ? <p className="text-sm text-muted-foreground">{codexHint}</p> : null}
        </>
      ) : (
        <Field label="Model" htmlFor="ai-model">
          <Input id="ai-model" value={model} onChange={(e) => setModel(e.target.value)} />
        </Field>
      )}
      <Field
        label={`API key${hasKey ? " (saved)" : ""}`}
        htmlFor="ai-key"
        hint={
          provider === "codex"
            ? "Optional for evaluation and drafts. Required for the assistant and CV import."
            : undefined
        }
      >
        <Input
          id="ai-key"
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={hasKey ? "••••••••" : "sk-…"}
          autoComplete="off"
        />
      </Field>
      {provider === "chatgpt" ? (
        <div>
          <button
            type="button"
            className="text-sm text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => setShowAdvanced((v) => !v)}
          >
            {showAdvanced ? "Hide advanced" : "Advanced (base URL)"}
          </button>
        </div>
      ) : null}
      {provider === "chatgpt" && showAdvanced ? (
        <Field label="Base URL" htmlFor="ai-url" hint="OpenAI-compatible endpoints (e.g. LM Studio).">
          <Input id="ai-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
        </Field>
      ) : null}
      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <div>
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </div>
    </form>
  );
}
