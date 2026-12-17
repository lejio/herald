import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { withTempDataRoot } from "./helpers.mjs";

describe("AI settings provider", () => {
  /** @type {Awaited<ReturnType<typeof withTempDataRoot>>} */
  let env;
  /** @type {typeof import("../evaluate.mjs")} */
  let evaluate;
  /** @type {typeof import("../paths.mjs")} */
  let paths;

  before(async () => {
    env = await withTempDataRoot();
    paths = await import("../paths.mjs");
    await paths.ensureDataLayout();
    evaluate = await import("../evaluate.mjs");
  });

  after(async () => {
    await env.cleanup();
  });

  it("saves and returns Codex CLI as the evaluation provider", () => {
    const saved = evaluate.setEvaluateSettings({
      provider: "codex",
      model: "gpt-4.1-mini",
      apiKey: "sk-test",
      codexModel: "gpt-6.1-sol",
    });
    assert.equal(saved.provider, "codex");
    assert.equal(saved.codexModel, "gpt-6.1-sol");
    const loaded = evaluate.getEvaluateSettings();
    assert.equal(loaded.provider, "codex");
    assert.equal(loaded.codexModel, "gpt-6.1-sol");
    assert.equal(loaded.apiKey, "sk-test");
  });

  it("can switch back to the ChatGPT API without dropping the key", () => {
    evaluate.setEvaluateSettings({ provider: "chatgpt" });
    const loaded = evaluate.getEvaluateSettings();
    assert.equal(loaded.provider, "chatgpt");
    assert.equal(loaded.apiKey, "sk-test");
  });

  it("persists developer prompts and context choices", () => {
    evaluate.setEvaluateSettings({
      evalPrompt: "custom evaluation",
      autofillPrompt: "custom autofill",
      evalContext: { cv: false },
      autofillContext: { evaluation: false },
    });
    const loaded = evaluate.getEvaluateSettings();
    assert.equal(loaded.evalPrompt, "custom evaluation");
    assert.equal(loaded.autofillPrompt, "custom autofill");
    assert.equal(loaded.evalContext.cv, false);
    assert.equal(loaded.autofillContext.evaluation, false);
    assert.equal(evaluate.setDeveloperMode(true), true);
    assert.equal(evaluate.getDeveloperMode(), true);
  });

  it("persists per-task models and falls back to the default model", () => {
    evaluate.setEvaluateSettings({
      model: "gpt-4.1-mini",
      codexModel: "gpt-6.1-sol",
      evalModel: "gpt-4.1",
      evalCodexModel: "gpt-5.4",
      autofillModel: "gpt-4.1-nano",
      autofillCodexModel: "gpt-5.4-mini",
    });
    const loaded = evaluate.getEvaluateSettings();
    assert.equal(loaded.evalModel, "gpt-4.1");
    assert.equal(loaded.autofillModel, "gpt-4.1-nano");
    assert.equal(evaluate.settingsForTask(loaded, "eval").model, "gpt-4.1");
    assert.equal(evaluate.settingsForTask(loaded, "eval").codexModel, "gpt-5.4");
    assert.equal(evaluate.settingsForTask(loaded, "autofill").model, "gpt-4.1-nano");
    assert.equal(evaluate.settingsForTask(loaded, "autofill").codexModel, "gpt-5.4-mini");

    evaluate.setEvaluateSettings({ evalModel: "", autofillCodexModel: "  " });
    const inherited = evaluate.getEvaluateSettings();
    assert.equal(inherited.evalModel, "");
    assert.equal(evaluate.settingsForTask(inherited, "eval").model, "gpt-4.1-mini");
    assert.equal(evaluate.settingsForTask(inherited, "autofill").codexModel, "gpt-6.1-sol");
    assert.equal(inherited.autofillModel, "gpt-4.1-nano");
  });
});
