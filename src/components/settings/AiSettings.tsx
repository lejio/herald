import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { toast } from "sonner";
import { api } from "@/api";
import { Field, selectClass } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function AiSettings() {
  const [provider, setProvider] = useState("chatgpt");
  const [model, setModel] = useState("gpt-4.1-mini");
  const [baseUrl, setBaseUrl] = useState("https://api.openai.com/v1");
  const [apiKey, setApiKey] = useState("");
  const [hasKey, setHasKey] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .aiSettings()
      .then((ai) => {
        setProvider(ai.provider || "chatgpt");
        setModel(ai.model || "gpt-4.1-mini");
        setBaseUrl(ai.baseUrl || "https://api.openai.com/v1");
        setHasKey(Boolean(ai.hasKey));
      })
      .catch(() => {});
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = { provider, model, baseUrl };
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
        Used to evaluate jobs and to power the floating assistant. Your key stays on this device. The assistant sends the
        messages you type, plus the parts of your profile, CV text and saved memory it needs to answer, to the provider
        below. It never sends your voluntary self-identification answers unless an application question asks for them.
        The assistant needs the ChatGPT API option (the Codex CLI can't be used for chat).
      </p>
      <Field label="Provider" htmlFor="ai-provider">
        <select id="ai-provider" value={provider} onChange={(e) => setProvider(e.target.value)} className={selectClass}>
          <option value="chatgpt">ChatGPT API</option>
          <option value="codex">Codex CLI</option>
        </select>
      </Field>
      {provider === "chatgpt" ? (
        <>
          <Field label="Model" htmlFor="ai-model">
            <Input id="ai-model" value={model} onChange={(e) => setModel(e.target.value)} />
          </Field>
          <Field label="Base URL" htmlFor="ai-url">
            <Input id="ai-url" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} />
          </Field>
          <Field label={`API key${hasKey ? " (saved)" : ""}`} htmlFor="ai-key">
            <Input
              id="ai-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder={hasKey ? "••••••••" : "sk-…"}
            />
          </Field>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          Requires <code className="font-mono">codex</code> on your PATH.
        </p>
      )}
      {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      <div>
        <Button type="submit" disabled={busy}>Save</Button>
      </div>
    </form>
  );
}
