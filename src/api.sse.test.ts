import { describe, expect, it } from "vitest";
import { parseScanSseChunk } from "./api";

describe("parseScanSseChunk", () => {
  it("parses status events", () => {
    expect(
      parseScanSseChunk('event: status\ndata: {"phase":"running"}'),
    ).toEqual({ type: "status", phase: "running" });
  });

  it("parses log events", () => {
    expect(
      parseScanSseChunk(
        'event: log\ndata: {"stream":"stdout","line":"hello"}',
      ),
    ).toEqual({ type: "log", stream: "stdout", line: "hello" });
  });

  it("parses done events", () => {
    expect(
      parseScanSseChunk(
        'event: done\ndata: {"exitCode":0,"receipt":{"ok":true}}',
      ),
    ).toEqual({
      type: "done",
      exitCode: 0,
      receipt: { ok: true },
    });
  });

  it("parses error events", () => {
    expect(
      parseScanSseChunk('event: error\ndata: {"message":"boom"}'),
    ).toEqual({ type: "error", message: "boom" });
  });

  it("returns null for empty data or malformed JSON", () => {
    expect(parseScanSseChunk("event: status\n")).toBeNull();
    expect(parseScanSseChunk("event: status\ndata: {not-json}")).toBeNull();
  });
});
