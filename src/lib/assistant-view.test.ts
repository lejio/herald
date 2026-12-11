import { describe, expect, it } from "vitest";
import { parseAssistantSseChunk, type ChatMessage } from "@/api";
import { buildTimeline, flattenPatch } from "./assistant-view";

describe("parseAssistantSseChunk", () => {
  it("parses each event type", () => {
    expect(parseAssistantSseChunk('event: text\ndata: {"delta":"hi"}')).toEqual({ type: "text", delta: "hi" });
    expect(parseAssistantSseChunk('event: done\ndata: {"awaiting":true}')).toEqual({ type: "done", awaiting: true });
    expect(parseAssistantSseChunk('event: error\ndata: {"message":"no","code":"X"}')).toEqual({
      type: "error",
      message: "no",
      code: "X",
    });
    expect(parseAssistantSseChunk('event: pending\ndata: {"calls":[{"id":"1"}]}')).toEqual({
      type: "pending",
      calls: [{ id: "1" }],
    });
    expect(parseAssistantSseChunk("event: nope\ndata: {}")).toBeNull();
    expect(parseAssistantSseChunk("event: text\ndata: {oops")).toBeNull();
  });
});

describe("buildTimeline", () => {
  const call = (id: string, name: string, args: object) => ({
    id,
    type: "function" as const,
    function: { name, arguments: JSON.stringify(args) },
  });

  it("shows messages and one-line activity for tool results", () => {
    const messages: ChatMessage[] = [
      { role: "user", content: "save my site and open links" },
      {
        role: "assistant",
        content: "On it.",
        tool_calls: [
          call("a", "propose_memory", { kind: "link", key: "Site", value: "https://a.dev" }),
          call("b", "navigate", { section: "profile", part: "links" }),
          call("c", "propose_memory", { kind: "note", key: "Pending", value: "x" }),
        ],
      },
      { role: "tool", tool_call_id: "a", content: JSON.stringify({ saved: true }) },
      { role: "tool", tool_call_id: "b", content: JSON.stringify({ ok: true, went: "profile/links" }) },
    ];
    const items = buildTimeline(messages);
    expect(items.map((i) => [i.type, "text" in i ? i.text : ""])).toEqual([
      ["user", "save my site and open links"],
      ["assistant", "On it."],
      ["activity", "Saved to memory: Site"],
      ["activity", "Opened profile/links"],
    ]);
  });

  it("reports declined proposals and tool errors", () => {
    const messages: ChatMessage[] = [
      {
        role: "assistant",
        content: null,
        tool_calls: [call("a", "propose_memory", { key: "K" }), call("b", "apply_fill_fields", {})],
      },
      { role: "tool", tool_call_id: "a", content: JSON.stringify({ declined: true }) },
      { role: "tool", tool_call_id: "b", content: JSON.stringify({ error: "not in apply mode" }) },
    ];
    const items = buildTimeline(messages);
    expect(items[0]).toMatchObject({ type: "activity", text: "Not saved to memory" });
    expect(items[1]).toMatchObject({ type: "activity", tone: "error" });
  });
});

describe("flattenPatch", () => {
  it("lists changed paths", () => {
    expect(flattenPatch({ linkedin: "https://x", authorization: { requiresSponsorship: "No" } })).toEqual([
      "linkedin: https://x",
      "authorization.requiresSponsorship: No",
    ]);
  });
});
