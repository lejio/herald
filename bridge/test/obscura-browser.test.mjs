import test from "node:test";
import assert from "node:assert/strict";
import { parseReadyFileText, resolveObscuraBin } from "../obscura-browser.mjs";
import { SCAN_TYPES } from "../scan-runner.mjs";

test("resolveObscuraBin prefers HERALD_OBSCURA_BIN then PROJECT_X_OBSCURA_BIN", () => {
  const prevHerald = process.env.HERALD_OBSCURA_BIN;
  const prevPx = process.env.PROJECT_X_OBSCURA_BIN;
  const prevCo = process.env.CAREER_OPS_OBSCURA_BIN;
  delete process.env.HERALD_OBSCURA_BIN;
  process.env.PROJECT_X_OBSCURA_BIN = "/tmp/project-x-obscura-bin";
  process.env.CAREER_OPS_OBSCURA_BIN = "/tmp/career-ops-obscura-bin";
  try {
    assert.equal(resolveObscuraBin(), "/tmp/project-x-obscura-bin");
    process.env.HERALD_OBSCURA_BIN = "/tmp/herald-obscura-bin";
    assert.equal(resolveObscuraBin(), "/tmp/herald-obscura-bin");
  } finally {
    if (prevHerald == null) delete process.env.HERALD_OBSCURA_BIN;
    else process.env.HERALD_OBSCURA_BIN = prevHerald;
    if (prevPx == null) delete process.env.PROJECT_X_OBSCURA_BIN;
    else process.env.PROJECT_X_OBSCURA_BIN = prevPx;
    if (prevCo == null) delete process.env.CAREER_OPS_OBSCURA_BIN;
    else process.env.CAREER_OPS_OBSCURA_BIN = prevCo;
  }
});

test("parseReadyFileText accepts Obscura JSON ready payload", () => {
  assert.equal(
    parseReadyFileText(
      '{"pid":25294,"host":"127.0.0.1","port":49164,"websocket_path":"/devtools/browser"}',
    ),
    "ws://127.0.0.1:49164/devtools/browser",
  );
  assert.equal(
    parseReadyFileText('{"host":"127.0.0.1","port":9,"websocket_path":"devtools/browser"}'),
    "ws://127.0.0.1:9/devtools/browser",
  );
  assert.equal(parseReadyFileText("ws://127.0.0.1:9222"), "ws://127.0.0.1:9222");
  assert.equal(parseReadyFileText("127.0.0.1:9222"), "ws://127.0.0.1:9222");
  assert.equal(parseReadyFileText(""), null);
  assert.equal(parseReadyFileText("{not-json"), null);
});

test("SCAN_TYPES includes ats-full", () => {
  assert.equal(SCAN_TYPES["ats-full"].script, "scan-ats-full.mjs");
});
