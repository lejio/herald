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
});
