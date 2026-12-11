import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplySession, InboxJob } from "../api";

const driver = vi.hoisted(() => ({
  embedded: true,
  start: vi.fn(),
  close: vi.fn(),
  setField: vi.fn(),
  focusField: vi.fn(),
  fillFromProfile: vi.fn(),
  submit: vi.fn(),
  uploadResume: vi.fn(),
  input: vi.fn(),
  stream: vi.fn(),
  setBounds: vi.fn(),
  setVisible: vi.fn(),
}));

vi.mock("@/lib/apply-driver", () => ({ createApplyDriver: () => driver }));
vi.mock("@/lib/apply-window", () => ({ currentPlacement: vi.fn() }));

import { ApplyPanel } from "./ApplyPanel";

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
    id: "native-1",
    jobId: 7,
    url: job.url,
    pageUrl: job.url,
    title: "Apply",
    status: "ready",
    message: null,
    submitLabel: "Submit application",
    viewport: { w: 1280, h: 720 },
    capabilities: { screenshot: false, upload: true },
    visible: false,
    embedded: true,
    notice: null,
    submitResult: null,
    fields: [
      { index: 0, kind: "text", label: "First name", name: "first", required: true, value: "" },
      { index: 1, kind: "file", label: "Resume/CV", name: "resume", required: true, value: "" },
    ],
    ...over,
  };
}

beforeEach(() => {
  Object.values(driver).forEach((m) => {
    if (typeof m === "function" && "mockReset" in m) (m as ReturnType<typeof vi.fn>).mockReset();
  });
  driver.start.mockResolvedValue({ session: makeSession() });
  driver.close.mockResolvedValue(undefined);
  driver.stream.mockImplementation(() => new Promise(() => {}));
  driver.setBounds.mockResolvedValue(undefined);
  driver.setVisible.mockResolvedValue(undefined);
});

describe("ApplyPanel (embedded webview)", () => {
  it("renders a placeholder for the native view and opens with its bounds", async () => {
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    expect(screen.getByTestId("apply-webview")).toBeTruthy();
    expect(await screen.findByLabelText(/first name/i)).toBeTruthy();
    expect(driver.start).toHaveBeenCalledWith(
      { id: 7, url: job.url },
      expect.objectContaining({
        bounds: expect.objectContaining({ x: expect.any(Number), width: expect.any(Number) }),
      }),
    );
  });

  it("has no browser-window toggle or separate-window explainer", async () => {
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    expect(screen.queryByRole("checkbox", { name: /show browser window/i })).toBeNull();
    expect(screen.queryByText(/open in its own browser window/i)).toBeNull();
    expect(screen.getByText(/stay in sync/i)).toBeTruthy();
  });

  it("offers Attach resume on file fields and reports success", async () => {
    const user = userEvent.setup();
    driver.uploadResume.mockResolvedValue({
      session: makeSession({
        fields: [
          { index: 0, kind: "text", label: "First name", name: "first", required: true, value: "" },
          { index: 1, kind: "file", label: "Resume/CV", name: "resume", required: true, value: "cv.pdf" },
        ],
      }),
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    expect(screen.getByText(/no file attached/i)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /attach resume/i }));
    await waitFor(() => expect(driver.uploadResume).toHaveBeenCalledWith("native-1", 1));
    expect(await screen.findByText("cv.pdf")).toBeTruthy();
    expect(screen.getByText(/attached your resume/i)).toBeTruthy();
  });

  it("shows upload failures", async () => {
    const user = userEvent.setup();
    driver.uploadResume.mockRejectedValue(new Error("No resume is set. Add one in Settings first."));
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    await user.click(screen.getByRole("button", { name: /attach resume/i }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/no resume is set/i);
  });

  it("still requires confirmation before submitting", async () => {
    const user = userEvent.setup();
    driver.submit.mockResolvedValue({
      session: makeSession({
        status: "submitted",
        submitResult: { outcome: "submitted", message: "done" },
      }),
    });
    render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    await user.click(screen.getByRole("button", { name: /submit application/i }));
    expect(driver.submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /confirm submit/i }));
    await waitFor(() => expect(driver.submit).toHaveBeenCalledWith("native-1", { confirm: true }));
  });

  it("closes the embedded view on unmount", async () => {
    const { unmount } = render(<ApplyPanel job={job} onClose={vi.fn()} />);
    await screen.findByLabelText(/first name/i);
    unmount();
    expect(driver.close).toHaveBeenCalledWith("native-1");
  });
});
