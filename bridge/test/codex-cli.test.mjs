import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildCodexExecArgs,
  formatCodexFailure,
  parseCodexModelCatalog,
  pickCodexModel,
} from "../codex-cli.mjs";
import { capabilitiesFor } from "../worker-capabilities.mjs";

describe("codex-cli helpers", () => {
  it("parses the Codex model catalog", () => {
    const models = parseCodexModelCatalog(
      JSON.stringify({
        models: [
          { id: "gpt-6.1-sol", display_name: "GPT-6.1-Sol", visibility: "list" },
          { id: "gpt-reserve", visibility: "hide" },
        ],
      }),
    );
    assert.equal(models[0].id, "gpt-6.1-sol");
    assert.equal(models[0].display, "GPT-6.1-Sol");
  });

  it("falls back when the configured Codex model is missing from the catalog", () => {
    const picked = pickCodexModel({
      preferred: "",
      configModel: "gpt-6.2-sol",
      models: [
        { id: "gpt-6.1-sol", visibility: "list" },
        { id: "gpt-reserve", visibility: "hide" },
      ],
    });
    assert.equal(picked.model, "gpt-6.1-sol");
    assert.equal(picked.fallbackFrom, "gpt-6.2-sol");
  });

  it("keeps an explicit Settings model", () => {
    const picked = pickCodexModel({
      preferred: "gpt-6-luna",
      configModel: "gpt-6.2-sol",
      models: [{ id: "gpt-6-luna", visibility: "list" }],
    });
    assert.equal(picked.model, "gpt-6-luna");
    assert.equal(picked.fallbackFrom, null);
  });

  it("puts -m before the prompt and keeps the prompt last", () => {
    const args = buildCodexExecArgs("draft answers", capabilitiesFor("apply-draft"), "gpt-6.1-sol");
    assert.ok(args.includes("-m"));
    assert.ok(args.includes("gpt-6.1-sol"));
    assert.equal(args[args.length - 1], "draft answers");
  });

  it("extracts the real Codex API error instead of the startup banner", () => {
    const message = formatCodexFailure({
      exitCode: 1,
      stderr: `Reading additional input from stdin...
OpenAI Codex v0.163.0
--------
workdir: /tmp
model: gpt-6.2-sol
ERROR: {"type":"error","status":400,"error":{"type":"invalid_request_error","message":"The 'gpt-6.2-sol' model is not supported when using Codex with a ChatGPT account."}}
`,
    });
    assert.match(message, /gpt-6.2-sol/);
    assert.doesNotMatch(message, /Reading additional input from stdin/);
  });
});
