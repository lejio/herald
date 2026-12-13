import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { withTempDataRoot } from "./helpers.mjs";

describe("px-fit slim evaluate prompt", () => {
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

  it("ships modes/px-fit.md under codeRoot", () => {
    const fit = join(paths.codeRoot(), "modes", "px-fit.md");
    assert.equal(existsSync(fit), true);
    assert.equal(evaluate.PX_FIT_MODE_FILE, "modes/px-fit.md");
  });

  it("buildCodexEvalPrompt uses px-fit and omits oferta/_shared", async () => {
    const prompt = await evaluate.buildCodexEvalPrompt({
      jdText: "Build APIs in Go.\nMust have: Go, PostgreSQL.",
      job: {
        company: "Acme",
        role: "Backend Engineer",
        url: "https://jobs.example.com/1",
      },
    });
    assert.match(prompt, /--- modes\/px-fit\.md ---/);
    assert.match(prompt, /slim job-fit evaluator/i);
    assert.match(prompt, /Build APIs in Go/);
    assert.doesNotMatch(prompt, /--- modes\/oferta\.md ---/);
    assert.doesNotMatch(prompt, /--- modes\/_shared\.md ---/);
    assert.doesNotMatch(prompt, /## Block F/i);
    assert.doesNotMatch(prompt, /## Block G/i);
  });
});
