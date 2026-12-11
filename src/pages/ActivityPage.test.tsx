import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityEntry } from "../api";

const mocks = vi.hoisted(() => ({
  activity: vi.fn(),
  activityRunning: vi.fn(),
}));

vi.mock("../api", () => ({
  api: { activity: mocks.activity, activityRunning: mocks.activityRunning },
}));

import { ActivityPage } from "./ActivityPage";

function entry(over: Partial<ActivityEntry> & { id: number }): ActivityEntry {
  return {
    ts: new Date().toISOString(),
    kind: "job_expired",
    message: "No longer available — moved to Skip",
    ...over,
  };
}

describe("ActivityPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.activity.mockResolvedValue({ entries: [], nextBefore: null });
    mocks.activityRunning.mockResolvedValue({ running: [] });
  });

  it("shows running activities with progress details", async () => {
    mocks.activityRunning.mockResolvedValue({
      running: [
        {
          id: "verify",
          kind: "verify_run",
          startedAt: new Date().toISOString(),
          title: "Verifying inbox jobs",
          progress: { done: 12, total: 40 },
          stats: [
            { label: "active", value: 9 },
            { label: "expired", value: 2 },
            { label: "uncertain", value: 1 },
          ],
          current: "Designer · Beta",
        },
      ],
    });
    render(<ActivityPage />);

    expect(await screen.findByText("Verifying inbox jobs")).toBeInTheDocument();
    expect(screen.getByText("12/40 verified")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "12",
    );
    expect(screen.getByText("expired")).toBeInTheDocument();
    expect(screen.getByText(/Designer · Beta/)).toBeInTheDocument();
    expect(screen.queryByText(/No activity yet/i)).toBeNull();
  });

  it("hides running activities that do not match the filter", async () => {
    const user = userEvent.setup();
    mocks.activityRunning.mockResolvedValue({
      running: [
        {
          id: "scan",
          kind: "scan_completed",
          startedAt: new Date().toISOString(),
          title: "Portals scan",
          stats: [{ label: "found", value: 3 }],
        },
      ],
    });
    render(<ActivityPage />);
    expect(await screen.findByText("Portals scan")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Verification" }));
    await waitFor(() =>
      expect(screen.queryByText("Portals scan")).toBeNull(),
    );
  });

  it("shows an empty state", async () => {
    render(<ActivityPage />);
    expect(await screen.findByText(/No activity yet/i)).toBeInTheDocument();
  });

  it("renders entries grouped under day headings", async () => {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    mocks.activity.mockResolvedValue({
      entries: [
        entry({
          id: 3,
          title: "Designer",
          company: "Beta",
          url: "https://jobs.example.com/2",
        }),
        entry({
          id: 2,
          kind: "verify_run",
          message: "Checked 2: 1 active, 1 expired, 0 uncertain",
        }),
        entry({
          id: 1,
          kind: "scan_completed",
          ts: yesterday.toISOString(),
          message: "portals scan finished: 5 found, 2 new in inbox",
        }),
      ],
      nextBefore: null,
    });
    render(<ActivityPage />);

    expect(await screen.findByText("Today")).toBeInTheDocument();
    expect(screen.getByText("Yesterday")).toBeInTheDocument();
    expect(screen.getByText("Checked 2: 1 active, 1 expired, 0 uncertain"))
      .toBeInTheDocument();
    const link = screen.getByRole("link", { name: /Designer/ });
    expect(link).toHaveAttribute("href", "https://jobs.example.com/2");
    expect(screen.getByText("Expired")).toBeInTheDocument();
  });

  it("requests the matching kinds when a filter is chosen", async () => {
    const user = userEvent.setup();
    render(<ActivityPage />);
    await screen.findByText(/No activity yet/i);

    await user.click(screen.getByRole("button", { name: "Verification" }));
    await waitFor(() =>
      expect(mocks.activity).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: "verify_run,job_expired" }),
      ),
    );

    await user.click(screen.getByRole("button", { name: "All" }));
    await waitFor(() =>
      expect(mocks.activity).toHaveBeenLastCalledWith(
        expect.objectContaining({ kind: undefined }),
      ),
    );
  });

  it("debounces search and passes it to the API", async () => {
    const user = userEvent.setup();
    render(<ActivityPage />);
    await screen.findByText(/No activity yet/i);

    await user.type(screen.getByLabelText("Search activity"), "beta");
    await waitFor(() =>
      expect(mocks.activity).toHaveBeenLastCalledWith(
        expect.objectContaining({ q: "beta" }),
      ),
    );
  });

  it("loads more using the cursor and appends", async () => {
    const user = userEvent.setup();
    mocks.activity
      .mockResolvedValueOnce({
        entries: [entry({ id: 10, message: "first page" })],
        nextBefore: 10,
      })
      .mockResolvedValueOnce({
        entries: [entry({ id: 9, message: "second page" })],
        nextBefore: null,
      });
    render(<ActivityPage />);

    await screen.findByText("first page");
    await user.click(screen.getByRole("button", { name: "Load more" }));

    expect(await screen.findByText("second page")).toBeInTheDocument();
    expect(screen.getByText("first page")).toBeInTheDocument();
    expect(mocks.activity).toHaveBeenLastCalledWith(
      expect.objectContaining({ before: 10 }),
    );
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
  });

  it("surfaces load errors", async () => {
    mocks.activity.mockRejectedValue(new Error("Bridge offline"));
    render(<ActivityPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Bridge offline");
  });
});
