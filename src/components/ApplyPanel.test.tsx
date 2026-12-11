import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplySession, InboxJob } from "../api";

const mocks = vi.hoisted(() => ({
  startApply: vi.fn(),
  closeApply: vi.fn(),
  setApplyField: vi.fn(),
  focusApplyField: vi.fn(),
  applyInput: vi.fn(),
  fillApplyFromProfile: vi.fn(),
  submitApply: vi.fn(),
  streamApply: vi.fn(),
  currentPlacement: vi.fn(),
}));

vi.mock("../api", () => ({
  api: {
    startApply: mocks.startApply,
    closeApply: mocks.closeApply,
    setApplyField: mocks.setApplyField,
    focusApplyField: mocks.focusApplyField,
    applyInput: mocks.applyInput,
    fillApplyFromProfile: mocks.fillApplyFromProfile,
    submitApply: mocks.submitApply,
  },
  streamApply: mocks.streamApply,
}));

vi.mock("@/lib/apply-window", () => ({ currentPlacement: mocks.currentPlacement }));

import { ApplyPanel, mapPreviewClick } from "./ApplyPanel";

const job: InboxJob = {
  id: 7,
  line: 0,
  done: false,
  status: "inbox",
  url: "https://jobs.example.com/7",
  company: "Acme",
  role: "Backend Engineer",
};

function makeSession(over: Partial<ApplySession> = {}): ApplySession {
  return {
    id: "sess-1",
    jobId: 7,
    url: job.url,
    pageUrl: job.url,
    title: "Apply",
    status: "ready",
    message: null,
    submitLabel: "Submit application",
    viewport: { w: 1280, h: 720 },
    capabilities: { screenshot: false },
    visible: false,
    notice: null,
    submitResult: null,
    fields: [
      { index: 0, kind: "text", label: "First name", name: "first", required: true, value: "" },
      { index: 1, kind: "email", label: "Email", name: "email", required: true, value: "" },
      { index: 2, kind: "file", label: "Resume", name: "resume", required: false, value: "", unsupported: true },
    ],
    ...over,
  };
}

beforeEach(() => {
  localStorage.clear();
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.startApply.mockResolvedValue({ session: makeSession() });
  mocks.closeApply.mockResolvedValue({ ok: true });
  mocks.focusApplyField.mockImplementation(async () => ({ session: makeSession() }));
  mocks.streamApply.mockImplementation(() => new Promise(() => {}));
  mocks.currentPlacement.mockResolvedValue({
    rect: { x: 1380, y: 80, width: 1000, height: 840 },
    beside: true,
  });
});

describe("mapPreviewClick", () => {
  it("scales preview coordinates to the page viewport", () => {
    const rect = { left: 10, top: 20, width: 640, height: 360 };
    expect(
      mapPreviewClick({ clientX: 330, clientY: 200 }, rect, { w: 1280, h: 720 }),
    ).toEqual({ x: 640, y: 360 });
  });

  it("ignores clicks outside the image", () => {
    const rect = { left: 0, top: 0, width: 100, height: 50 };
    expect(mapPreviewClick({ clientX: 200, clientY: 10 }, rect, { w: 1280, h: 720 })).toBeNull();
    expect(mapPreviewClick({ clientX: 5, clientY: 5 }, { ...rect, width: 0 }, { w: 1, h: 1 })).toBeNull();
  });
});

describe("ApplyPanel", () => {
  it("opens the application and lists its fields", async () => {
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect(await screen.findByLabelText(/first name/i)).toBeTruthy();
    expect(mocks.startApply).toHaveBeenCalledWith(
      7,
      expect.objectContaining({ visible: true }),
    );
    expect(screen.getByLabelText(/email/i)).toBeTruthy();
    expect(screen.getByText(/file uploads aren.t supported/i)).toBeTruthy();
    expect(screen.getByText(/2 required left/i)).toBeTruthy();
  });

  it("asks for a real browser window placed beside the app", async () => {
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    expect(mocks.startApply).toHaveBeenCalledWith(7, {
      visible: true,
      placement: { x: 1380, y: 80, width: 1000, height: 840 },
    });
  });

  it("doesn't guess a position when the window can't be measured", async () => {
    mocks.currentPlacement.mockResolvedValue(null);
    mocks.startApply.mockResolvedValue({ session: makeSession({ visible: true }) });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect(await screen.findByText(/couldn.t measure this window/i)).toBeTruthy();
    expect(mocks.startApply).toHaveBeenCalledWith(7, { visible: true, placement: null });
  });

  it("warns when there is no room beside the app", async () => {
    mocks.currentPlacement.mockResolvedValue({
      rect: { x: 756, y: 0, width: 756, height: 900 },
      beside: false,
    });
    mocks.startApply.mockResolvedValue({ session: makeSession({ visible: true }) });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect(await screen.findByText(/wasn.t room beside this app/i)).toBeTruthy();
  });

  it("explains the visible window and any fallback notice", async () => {
    mocks.startApply.mockResolvedValue({
      session: makeSession({ visible: true, notice: "No Chrome found. Using the hidden browser instead." }),
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect(await screen.findByText(/open in its own browser window/i)).toBeTruthy();
    expect(screen.getByText(/using the hidden browser instead/i)).toBeTruthy();
    expect(screen.getByText(/attach the file in the browser window/i)).toBeTruthy();
  });

  it("restarts hidden when the browser-window toggle is turned off, and remembers it", async () => {
    const user = userEvent.setup();
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    await user.click(screen.getByRole("checkbox", { name: /show browser window/i }));
    await waitFor(() => expect(mocks.startApply).toHaveBeenCalledTimes(2));
    expect(mocks.startApply.mock.calls[1][1]).toEqual({ visible: false, placement: null });
    expect(mocks.closeApply).toHaveBeenCalledWith("sess-1");
    expect(localStorage.getItem("px.applyVisibleBrowser")).toBe("0");
  });

  it("tells the user when the browser window was closed", async () => {
    mocks.streamApply.mockImplementation(async (_sid: string, onEvent: (e: unknown) => void) => {
      onEvent({ type: "error", message: "Apply session not found or expired" });
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/browser window was closed/i);
  });

  it("commits a typed value when the field loses focus", async () => {
    const user = userEvent.setup();
    mocks.setApplyField.mockResolvedValue({
      session: makeSession({
        fields: [
          { index: 0, kind: "text", label: "First name", name: "first", required: true, value: "Ada" },
          { index: 1, kind: "email", label: "Email", name: "email", required: true, value: "" },
        ],
      }),
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    const input = await screen.findByLabelText(/first name/i);
    await user.type(input, "Ada");
    await user.tab();
    await waitFor(() => expect(mocks.setApplyField).toHaveBeenCalledWith("sess-1", 0, "Ada"));
  });

  it("walks to the next field with the Next button", async () => {
    const user = userEvent.setup();
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    await user.click(screen.getByRole("button", { name: /next field/i }));
    await waitFor(() => expect(mocks.focusApplyField).toHaveBeenCalledWith("sess-1", 1));
  });

  it("fills from the profile only when asked", async () => {
    const user = userEvent.setup();
    mocks.fillApplyFromProfile.mockResolvedValue({ session: makeSession(), filled: 2 });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    expect(mocks.fillApplyFromProfile).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /fill from profile/i }));
    await waitFor(() => expect(mocks.fillApplyFromProfile).toHaveBeenCalledWith("sess-1"));
    expect(await screen.findByText(/filled 2 fields/i)).toBeTruthy();
  });

  it("never submits until the user confirms", async () => {
    const user = userEvent.setup();
    mocks.submitApply.mockResolvedValue({
      session: makeSession({
        status: "submitted",
        submitResult: { outcome: "submitted", message: "The page confirms your application was submitted." },
      }),
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);

    await user.click(screen.getByRole("button", { name: /submit application/i }));
    expect(mocks.submitApply).not.toHaveBeenCalled();
    expect(screen.getByRole("alertdialog", { name: /confirm submission/i })).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(mocks.submitApply).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: /submit application/i }));
    await user.click(screen.getByRole("button", { name: /confirm submit/i }));
    await waitFor(() =>
      expect(mocks.submitApply).toHaveBeenCalledWith("sess-1", { confirm: true }),
    );
    expect(await screen.findByText(/application submitted/i)).toBeTruthy();
  });

  it("offers Mark as applied after a submit, never automatically", async () => {
    const user = userEvent.setup();
    const onMarkApplied = vi.fn();
    mocks.startApply.mockResolvedValue({
      session: makeSession({
        status: "submitted",
        submitResult: { outcome: "submitted", message: "done" },
      }),
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} onMarkApplied={onMarkApplied} />);
    const btn = await screen.findByRole("button", { name: /mark as applied/i });
    expect(onMarkApplied).not.toHaveBeenCalled();
    await user.click(btn);
    expect(onMarkApplied).toHaveBeenCalledTimes(1);
  });

  it("shows a fallback when no form is found", async () => {
    mocks.startApply.mockResolvedValue({
      session: makeSession({
        status: "no_form",
        fields: [],
        message: "Couldn't find the application form automatically.",
      }),
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect(await screen.findByText(/no application form found/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /open original/i })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /submit application/i }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it("surfaces start errors such as a busy browser", async () => {
    mocks.startApply.mockRejectedValue(new Error("The browser is busy."));
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect((await screen.findByRole("alert")).textContent).toContain("The browser is busy.");
  });

  it("closes the Obscura session on unmount", async () => {
    const { unmount } = render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    unmount();
    expect(mocks.closeApply).toHaveBeenCalledWith("sess-1");
  });

  it("closes a session that finished starting after unmount", async () => {
    let resolve!: (v: { session: ApplySession }) => void;
    mocks.startApply.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { unmount } = render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await waitFor(() => expect(mocks.startApply).toHaveBeenCalled());
    unmount();
    resolve({ session: makeSession() });
    await waitFor(() => expect(mocks.closeApply).toHaveBeenCalledWith("sess-1"));
  });
});
