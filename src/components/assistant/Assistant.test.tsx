import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AssistantStreamEvent, ChatMessage } from "@/api";
import type { AppRoute } from "@/lib/routing";

const streamMock = vi.fn();
const saveMemory = vi.fn();
const applyPreferences = vi.fn();

vi.mock("@/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/api")>();
  return {
    ...actual,
    streamAssistantChat: (...args: unknown[]) => streamMock(...args),
    api: {
      ...actual.api,
      assistantThread: vi.fn(async () => ({ messages: [] })),
      clearAssistantThread: vi.fn(async () => ({ ok: true })),
      saveMemory: (...args: unknown[]) => saveMemory(...args),
      updateProfile: vi.fn(),
      applyPreferences: (...args: unknown[]) => applyPreferences(...args),
    },
  };
});

import { AssistantMount } from "./AssistantMount";
import { AssistantProvider } from "./AssistantProvider";

type Script = (ev: (e: AssistantStreamEvent) => void, messages: ChatMessage[]) => void;

/** Each call to the stream plays the next script. */
function script(...turns: Script[]) {
  streamMock.mockImplementation(
    async (body: { messages: ChatMessage[] }, onEvent: (e: AssistantStreamEvent) => void) => {
      const turn = turns.shift();
      turn?.(onEvent, body.messages);
    },
  );
}

function Harness({ route = { section: "pipeline", status: "inbox" } as AppRoute, go = vi.fn() }) {
  const toggleRef = useRef<(() => void) | null>(null);
  return (
    <AssistantProvider route={route} go={go}>
      <AssistantMount toggleRef={toggleRef} onOpenAiSettings={() => {}} onOpenMemory={() => {}} />
    </AssistantProvider>
  );
}

beforeEach(() => {
  streamMock.mockReset();
  saveMemory.mockReset();
  applyPreferences.mockReset();
});

describe("Assistant", () => {
  it("opens from the floating button and shows a reply", async () => {
    const user = userEvent.setup();
    script((emit) => {
      emit({ type: "text", delta: "Hi" });
      emit({ type: "append", messages: [{ role: "assistant", content: "Hi there" }] });
      emit({ type: "done", awaiting: false });
    });
    render(<Harness />);
    expect(screen.queryByTestId("assistant-panel")).toBeNull();
    await user.click(screen.getByTestId("assistant-fab"));
    expect(screen.getByTestId("assistant-panel")).toBeTruthy();

    await user.type(screen.getByLabelText("Message the assistant"), "hello{Enter}");
    expect(await screen.findByText("Hi there")).toBeTruthy();
    expect(screen.getByText("hello")).toBeTruthy();
    // The history sent to the bridge has the user's message.
    expect(streamMock.mock.calls[0][0].messages).toEqual([{ role: "user", content: "hello" }]);
    expect(streamMock.mock.calls[0][0].context.route).toEqual({ section: "pipeline", status: "inbox" });
  });

  it("runs a navigation request and continues the turn with its result", async () => {
    const user = userEvent.setup();
    const go = vi.fn();
    script(
      (emit) => {
        emit({
          type: "append",
          messages: [
            {
              role: "assistant",
              content: null,
              tool_calls: [
                { id: "n1", type: "function", function: { name: "navigate", arguments: '{"section":"cvs"}' } },
              ],
            },
          ],
        });
        emit({ type: "pending", calls: [{ id: "n1", name: "navigate", kind: "client", arguments: { section: "cvs" } }] });
        emit({ type: "done", awaiting: true });
      },
      (emit, messages) => {
        // The tool result was appended before the follow-up call.
        expect(messages[messages.length - 1]).toMatchObject({ role: "tool", tool_call_id: "n1" });
        emit({ type: "append", messages: [{ role: "assistant", content: "Here are your CVs." }] });
        emit({ type: "done", awaiting: false });
      },
    );
    render(<Harness go={go} />);
    await user.click(screen.getByTestId("assistant-fab"));
    await user.type(screen.getByLabelText("Message the assistant"), "show my cvs{Enter}");
    expect(await screen.findByText("Here are your CVs.")).toBeTruthy();
    expect(go).toHaveBeenCalledWith({ section: "cvs" });
    expect(screen.getByText("Opened cvs")).toBeTruthy();
  });

  it("saves memory only after the user confirms", async () => {
    const user = userEvent.setup();
    saveMemory.mockResolvedValue({ memory: { kind: "link", key: "Portfolio" } });
    script(
      (emit) => {
        emit({
          type: "append",
          messages: [
            {
              role: "assistant",
              content: "Want me to remember that?",
              tool_calls: [
                {
                  id: "m1",
                  type: "function",
                  function: { name: "propose_memory", arguments: '{"kind":"link","key":"Portfolio","value":"https://ada.dev"}' },
                },
              ],
            },
          ],
        });
        emit({
          type: "pending",
          calls: [{ id: "m1", name: "propose_memory", kind: "proposal", arguments: { kind: "link", key: "Portfolio", value: "https://ada.dev" } }],
        });
        emit({ type: "done", awaiting: true });
      },
      (emit, messages) => {
        expect(JSON.parse((messages[messages.length - 1] as { content: string }).content)).toMatchObject({ saved: true });
        emit({ type: "append", messages: [{ role: "assistant", content: "Saved." }] });
        emit({ type: "done", awaiting: false });
      },
    );
    render(<Harness />);
    await user.click(screen.getByTestId("assistant-fab"));
    await user.type(screen.getByLabelText("Message the assistant"), "my site is ada.dev{Enter}");

    expect(await screen.findByTestId("proposal-card")).toBeTruthy();
    expect(saveMemory).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(saveMemory).toHaveBeenCalledTimes(1));
    expect(saveMemory.mock.calls[0][0]).toMatchObject({ kind: "link", key: "Portfolio", value: "https://ada.dev", source: "chat" });
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(screen.queryByTestId("proposal-card")).toBeNull();
  });

  it("reports a declined suggestion back to the model without saving", async () => {
    const user = userEvent.setup();
    script(
      (emit) => {
        emit({
          type: "append",
          messages: [
            {
              role: "assistant",
              content: null,
              tool_calls: [
                { id: "m1", type: "function", function: { name: "propose_memory", arguments: '{"kind":"fact","key":"K","value":"V"}' } },
              ],
            },
          ],
        });
        emit({ type: "pending", calls: [{ id: "m1", name: "propose_memory", kind: "proposal", arguments: { kind: "fact", key: "K", value: "V" } }] });
        emit({ type: "done", awaiting: true });
      },
      (emit, messages) => {
        expect(JSON.parse((messages[messages.length - 1] as { content: string }).content)).toEqual({ declined: true });
        emit({ type: "append", messages: [{ role: "assistant", content: "No problem." }] });
        emit({ type: "done", awaiting: false });
      },
    );
    render(<Harness />);
    await user.click(screen.getByTestId("assistant-fab"));
    await user.type(screen.getByLabelText("Message the assistant"), "hm{Enter}");
    await user.click(await screen.findByRole("button", { name: /not now/i }));
    expect(await screen.findByText("No problem.")).toBeTruthy();
    expect(saveMemory).not.toHaveBeenCalled();
  });

  it("shows a setup button when the AI isn't configured", async () => {
    const user = userEvent.setup();
    script((emit) => {
      emit({ type: "error", message: "Add an API key in Settings → AI to use the assistant.", code: "LLM_NO_KEY" });
    });
    render(<Harness />);
    await user.click(screen.getByTestId("assistant-fab"));
    await user.type(screen.getByLabelText("Message the assistant"), "hi{Enter}");
    expect(await screen.findByRole("button", { name: /open ai settings/i })).toBeTruthy();
  });

  it("offers form-filling help in Apply mode", async () => {
    const user = userEvent.setup();
    render(<Harness route={{ section: "apply", jobId: "5" }} />);
    await user.click(screen.getByTestId("assistant-fab"));
    expect(screen.getByRole("button", { name: /fill what you can/i })).toBeTruthy();
  });

  it("applies a preferences suggestion on Save and tells the pages to refresh", async () => {
    const user = userEvent.setup();
    applyPreferences.mockResolvedValue({ preferences: {} });
    const changed = vi.fn();
    window.addEventListener("px:data-changed", changed);
    const patch = { locationsAllow: { add: ["Remote"] }, minSalaryUSD: 120000 };
    script(
      (emit) => {
        emit({
          type: "append",
          messages: [
            {
              role: "assistant",
              content: null,
              tool_calls: [
                { id: "p1", type: "function", function: { name: "propose_preferences_update", arguments: JSON.stringify({ patch, summary: "x" }) } },
              ],
            },
          ],
        });
        emit({ type: "pending", calls: [{ id: "p1", name: "propose_preferences_update", kind: "proposal", arguments: { patch, summary: "x" } }] });
        emit({ type: "done", awaiting: true });
      },
      (emit, messages) => {
        expect(JSON.parse((messages[messages.length - 1] as { content: string }).content)).toMatchObject({ saved: true });
        emit({ type: "append", messages: [{ role: "assistant", content: "Done." }] });
        emit({ type: "done", awaiting: false });
      },
    );
    render(<Harness route={{ section: "discover", sub: "preferences" }} />);
    await user.click(screen.getByTestId("assistant-fab"));
    await user.type(screen.getByLabelText("Message the assistant"), "add remote{Enter}");
    expect(await screen.findByText(/locationsAllow: \+ Remote/)).toBeTruthy();
    expect(applyPreferences).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => expect(applyPreferences).toHaveBeenCalledWith(patch));
    expect(await screen.findByText("Done.")).toBeTruthy();
    expect(changed).toHaveBeenCalled();
    expect((changed.mock.calls[0][0] as CustomEvent).detail).toEqual({ kind: "preferences" });
    window.removeEventListener("px:data-changed", changed);
  });
});
