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
  const [developerMode, setDeveloperMode] = useState(false);
  const [evalPrompt, setEvalPrompt] = useState("");
  const [autofillPrompt, setAutofillPrompt] = useState("");
  const [evalContext, setEvalContext] = useState<Record<string, boolean>>({});
  const [autofillContext, setAutofillContext] = useState<Record<string, boolean>>({});
  const [evalModel, setEvalModel] = useState("");
  const [evalCodexModel, setEvalCodexModel] = useState("");
  const [autofillModel, setAutofillModel] = useState("");
  const [autofillCodexModel, setAutofillCodexModel] = useState("");

  useEffect(() => {
    api
      .aiSettings()
      .then((ai) => {
        setProvider(ai.provider === "codex" ? "codex" : "chatgpt");
        setModel(ai.model || "gpt-4.1-mini");
        setCodexModel(ai.codexModel || "");
        setBaseUrl(ai.baseUrl || "https://api.openai.com/v1");
        setHasKey(Boolean(ai.hasKey));
        setEvalPrompt(ai.evalPrompt || "");
        setAutofillPrompt(ai.autofillPrompt || "");
        setEvalContext(ai.evalContext || {});
        setAutofillContext(ai.autofillContext || {});
        setEvalModel(ai.evalModel || "");
        setEvalCodexModel(ai.evalCodexModel || "");
        setAutofillModel(ai.autofillModel || "");
        setAutofillCodexModel(ai.autofillCodexModel || "");
        if (ai.baseUrl && ai.baseUrl !== "https://api.openai.com/v1") {
          setShowAdvanced(true);
        }
      })
      .catch(() => {});
    api.developerSettings().then((s) => setDeveloperMode(s.enabled)).catch(() => {});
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
        evalPrompt,
        autofillPrompt,
        evalContext,
        autofillContext,
        evalModel,
        evalCodexModel,
        autofillModel,
        autofillCodexModel,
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

  function resetPrompt(kind: "eval" | "autofill") {
    const defaults = kind === "eval"
      ? "You are Herald's slim job-fit evaluator, HEADLESS, on the user's own machine.\nFollow the supplied fit mode exactly. Do NOT invent interview plans, company research, or legitimacy essays. Do NOT use the full career-ops report.\nDo NOT save or edit any file, run scripts, or allocate report numbers. Output the short report between <<report-md>> and <</report-md>>. Include the Machine Summary YAML fence. Never submit an application, fill forms, or contact anyone.\nAfter the envelope, end with EXACTLY one final line: VERDICT: {score}/5 — {reason in 12 words or fewer}"
      : "You draft answers for a job application form. Return ONLY a JSON object:\n{\"answers\":{\"<index>\":{\"value\":\"<string>\",\"needs_confirmation\":true|false}}}\n\nUse only facts from the trusted context. Never invent employers, dates, degrees, metrics, or visa status. Skip password and file fields and fields already marked filled. For select/radio/combobox, use one of the listed options exactly. Leave EEO and self-identification fields blank unless an explicit saved answer is provided. Set needs_confirmation when unsure or when the answer is sensitive. Keep free-text concise and specific to this job. Do not wrap JSON in markdown fences.";
    if (kind === "eval") setEvalPrompt(defaults);
    else setAutofillPrompt(defaults);
  }

  const contextLabels: Record<string, string> = {
    profile: "Profile and saved answers",
    cv: "CV text",
    job: "Job and company details",
    jobDescription: "Job description",
    evaluation: "Saved evaluation report",
    formFields: "Application form fields",
  };
  function ContextChecks({ value, setValue }: { value: Record<string, boolean>; setValue: (v: Record<string, boolean>) => void }) {
    return <div className="grid gap-2 sm:grid-cols-2">{Object.entries(contextLabels).map(([key, label]) => (
      <label key={key} className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-primary" checked={value[key] !== false} onChange={(e) => setValue({ ...value, [key]: e.target.checked })} />
        {label}
      </label>
    ))}</div>;
  }

  function TaskModelField({
    id,
    label,
    chatValue,
    onChatChange,
    codexValue,
    onCodexChange,
  }: {
    id: string;
    label: string;
    chatValue: string;
    onChatChange: (value: string) => void;
    codexValue: string;
    onCodexChange: (value: string) => void;
  }) {
    if (provider === "codex") {
      const fallback = codexModel
        ? (codexModels.find((m) => m.id === codexModel)?.display || codexModel)
        : "Codex default";
      return (
        <Field label={label} htmlFor={id} hint="Leave on default to use the Codex model above.">
          <select
            id={id}
            value={codexValue}
            onChange={(e) => onCodexChange(e.target.value)}
            className={selectClass}
          >
            <option value="">Use default ({fallback})</option>
            {codexModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display || m.id}
              </option>
            ))}
          </select>
        </Field>
      );
    }
    return (
      <Field label={label} htmlFor={id} hint="Leave blank to use the model above.">
        <Input
          id={id}
          value={chatValue}
          onChange={(e) => onChatChange(e.target.value)}
          placeholder={model || "gpt-4.1-mini"}
        />
      </Field>
    );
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
      {developerMode ? (
        <div className="mt-2 space-y-5 rounded-2xl border border-dashed border-border p-4">
          <div>
            <h3 className="text-sm font-semibold">Developer settings</h3>
            <p className="mt-1 text-sm text-muted-foreground">Customize the model, instructions, and context for each AI task.</p>
          </div>
          <TaskModelField
            id="eval-model"
            label="Evaluation model"
            chatValue={evalModel}
            onChatChange={setEvalModel}
            codexValue={evalCodexModel}
            onCodexChange={setEvalCodexModel}
          />
          <Field label="Evaluation prompt" htmlFor="eval-prompt" hint="The job description is still marked as untrusted context.">
            <textarea id="eval-prompt" className="min-h-36 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={evalPrompt} onChange={(e) => setEvalPrompt(e.target.value)} />
          </Field>
          <ContextChecks value={evalContext} setValue={setEvalContext} />
          <Button type="button" variant="outline" onClick={() => resetPrompt("eval")}>Restore evaluation default</Button>
          <TaskModelField
            id="autofill-model"
            label="Auto fill model"
            chatValue={autofillModel}
            onChatChange={setAutofillModel}
            codexValue={autofillCodexModel}
            onCodexChange={setAutofillCodexModel}
          />
          <Field label="Auto fill prompt" htmlFor="autofill-prompt" hint="Controls draft answers; Herald still validates them before filling.">
            <textarea id="autofill-prompt" className="min-h-36 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm" value={autofillPrompt} onChange={(e) => setAutofillPrompt(e.target.value)} />
          </Field>
          <ContextChecks value={autofillContext} setValue={setAutofillContext} />
          <Button type="button" variant="outline" onClick={() => resetPrompt("autofill")}>Restore auto fill default</Button>
        </div>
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
