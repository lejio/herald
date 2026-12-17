import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxJob, VerifyInboxResult } from "../api";

const mocks = vi.hoisted(() => ({
  jobs: vi.fn(),
  verifyInbox: vi.fn(),
  getJobEvaluation: vi.fn(async () => ({ evaluation: null })),
  runBulkStatusStream: vi.fn(async () => undefined),
  runAutoFilterStream: vi.fn(async () => undefined),
}));

vi.mock("../api", () => ({
  api: {
    jobs: mocks.jobs,
    verifyInbox: mocks.verifyInbox,
    getJobEvaluation: mocks.getJobEvaluation,
    companies: vi.fn(async () => ({ companies: [] })),
    startRunningBulk: vi.fn(async () => ({ run: null })),
    updateRunningBulk: vi.fn(async () => ({ run: null })),
    finishRunningBulk: vi.fn(async () => ({ run: null, existed: false })),
  },
  runEvaluateStream: vi.fn(),
  runTailoredCvStream: vi.fn(),
  runCoverStream: vi.fn(),
  runAutoFilterStream: mocks.runAutoFilterStream,
  runBulkStatusStream: mocks.runBulkStatusStream,
}));

import { JobsPage } from "./JobsPage";

const COUNTS = {
  inbox: 2,
  evaluate: 0,
  ready: 0,
  applied: 0,
  interview: 0,
  rejected: 0,
  accepted: 0,
  skip: 0,
};

function job(id: number, company: string, role: string): InboxJob {
  return {
    id,
    line: id,
    done: false,
    status: "inbox",
    url: `https://jobs.example.com/${id}`,
    company,
    role,
  };
}

const JOBS = [job(1, "Acme", "Backend Engineer"), job(2, "Beta", "Designer")];

function verifyResult(over: Partial<VerifyInboxResult> = {}): VerifyInboxResult {
  return {
    checked: 2,
    active: 1,
    expired: 1,
    uncertain: 0,
    skipped: 0,
    results: [
      { url: JOBS[0].url, result: "active" },
      { url: JOBS[1].url, result: "expired", reason: "listing_removed" },
    ],
    ...over,
  };
}

function renderPage(props: Partial<Parameters<typeof JobsPage>[0]> = {}) {
  return render(
    <JobsPage status="inbox" onStatusChange={() => {}} {...props} />,
  );
}

describe("JobsPage verify", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // jsdom has no CSS.escape; JobsPage uses it for scroll-into-view.
    if (!("CSS" in globalThis)) {
      Object.assign(globalThis, { CSS: { escape: (s: string) => s } });
    } else if (!(globalThis.CSS as { escape?: unknown }).escape) {
      (globalThis.CSS as unknown as { escape: (s: string) => string }).escape = (
        s,
      ) => s;
    }
    Element.prototype.scrollIntoView = vi.fn();
    if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
    }
    if (!Element.prototype.setPointerCapture) {
      Element.prototype.setPointerCapture = () => {};
    }
    if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => {};
    }
    mocks.jobs.mockResolvedValue({ jobs: JOBS, counts: COUNTS });
    mocks.verifyInbox.mockResolvedValue(verifyResult());
  });

  it("verifies everything when nothing is selected", async () => {
    const user = userEvent.setup();
    renderPage();

    const button = await screen.findByRole("button", { name: /verify all/i });
    await user.click(button);

    expect(mocks.verifyInbox).toHaveBeenCalledWith(undefined);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Checked 2: 1 still available, 1 expired (moved to Skip), 0 couldn't be determined.",
    );
  });

  it("verifies only the checked rows", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("checkbox", { name: "Select Designer" }),
    );
    const button = screen.getByRole("button", { name: "Verify (1)" });
    await user.click(button);

    expect(mocks.verifyInbox).toHaveBeenCalledWith([JOBS[1].url]);
    // Selection is cleared after a run.
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: /verify all/i }),
      ).toBeInTheDocument(),
    );
  });

  it("select-all checks every row and updates the label", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(
      await screen.findByRole("checkbox", { name: "Select all jobs" }),
    );
    expect(
      screen.getByRole("button", { name: "Verify (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Select unevaluated" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Select all jobs" }));
    expect(
      screen.getByRole("button", { name: /verify all/i }),
    ).toBeInTheDocument();
  });

  it("selects and deselects every job in a company group", async () => {
    const user = userEvent.setup();
    mocks.jobs.mockResolvedValue({
      jobs: [
        job(1, "Acme", "Backend Engineer"),
        job(2, "Acme", "Frontend Engineer"),
        job(3, "Beta", "Designer"),
      ],
      counts: { ...COUNTS, inbox: 3 },
    });
    renderPage();

    await user.click(
      await screen.findByRole("checkbox", { name: "Select all Acme jobs" }),
    );
    expect(
      screen.getByRole("button", { name: "Verify (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Backend Engineer" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Frontend Engineer" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Designer" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select all jobs" }),
    ).toHaveAttribute("aria-checked", "mixed");

    await user.click(
      screen.getByRole("checkbox", { name: "Select Backend Engineer" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Select all Acme jobs" }),
    ).toHaveAttribute("aria-checked", "mixed");

    await user.click(
      screen.getByRole("checkbox", { name: "Select all Acme jobs" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Select Backend Engineer" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Frontend Engineer" }),
    ).toBeChecked();

    await user.click(
      screen.getByRole("checkbox", { name: "Select all Acme jobs" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Select Backend Engineer" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Frontend Engineer" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: /verify all/i }),
    ).toBeInTheDocument();
  });

  it("selects only evaluated or unevaluated inbox jobs", async () => {
    const user = userEvent.setup();
    mocks.jobs.mockResolvedValue({
      jobs: [
        { ...JOBS[0], score: 4.2 },
        JOBS[1],
        { ...job(3, "Gamma", "Writer"), score: 2.1 },
      ],
      counts: { ...COUNTS, inbox: 3 },
    });
    renderPage();

    await user.click(
      await screen.findByRole("checkbox", { name: "Select all jobs" }),
    );
    await user.click(screen.getByRole("button", { name: "Select evaluated" }));
    expect(
      screen.getByRole("button", { name: "Verify (2)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Backend Engineer" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Writer" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Designer" }),
    ).not.toBeChecked();

    await user.click(
      screen.getByRole("button", { name: "More selection options" }),
    );
    await user.click(
      await screen.findByRole("menuitem", { name: "Select unevaluated (1)" }),
    );
    expect(
      screen.getByRole("button", { name: "Verify (1)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("checkbox", { name: "Select Designer" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Select Backend Engineer" }),
    ).not.toBeChecked();
  });

  it("hides inbox selection scopes on other pipeline tabs", async () => {
    mocks.jobs.mockResolvedValue({
      jobs: [{ ...JOBS[0], status: "applied", score: 4 }],
      counts: COUNTS,
    });
    renderPage({ status: "applied" });

    await screen.findAllByText("Backend Engineer");
    expect(
      screen.queryByRole("button", { name: "More selection options" }),
    ).toBeNull();
  });

  it("scopes verification to search results when nothing is checked", async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByRole("button", { name: /verify all/i });
    await user.type(screen.getByLabelText("Search jobs"), "acme");

    const button = await screen.findByRole("button", {
      name: "Verify shown (1)",
    });
    await user.click(button);
    expect(mocks.verifyInbox).toHaveBeenCalledWith([JOBS[0].url]);
  });

  it("shows an error and re-enables the button when verification fails", async () => {
    const user = userEvent.setup();
    mocks.verifyInbox.mockRejectedValueOnce(
      new Error("A verification is already running"),
    );
    renderPage();

    await user.click(await screen.findByRole("button", { name: /verify all/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A verification is already running",
    );
    expect(screen.getByRole("button", { name: /verify all/i })).toBeEnabled();
  });

  it("links to the activity page from the summary", async () => {
    const user = userEvent.setup();
    const onGoActivity = vi.fn();
    renderPage({ onGoActivity });

    await user.click(await screen.findByRole("button", { name: /verify all/i }));
    await user.click(
      await screen.findByRole("button", { name: "View activity" }),
    );
    expect(onGoActivity).toHaveBeenCalledTimes(1);
  });

  it("hides verify controls outside the inbox tab but keeps row checkboxes", async () => {
    mocks.jobs.mockResolvedValue({
      jobs: [{ ...JOBS[0], status: "applied" }],
      counts: COUNTS,
    });
    renderPage({ status: "applied" });

    // Appears in both the list row and the detail panel.
    await screen.findAllByText("Backend Engineer");
    expect(screen.queryByRole("button", { name: /verify/i })).toBeNull();
    expect(screen.getAllByRole("checkbox").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: /interview selected|interview \(/i }),
    ).toBeTruthy();
  });

  it("shows Evaluate selected on the inbox tab", async () => {
    mocks.jobs.mockResolvedValue({
      jobs: [{ ...JOBS[0], status: "inbox" }],
      counts: COUNTS,
    });
    renderPage({ status: "inbox" });
    await screen.findAllByText("Backend Engineer");
    expect(
      screen.getByRole("button", { name: /evaluate selected|evaluate \(/i }),
    ).toBeTruthy();
  });

  it("does not show an Evaluate pipeline tab", async () => {
    renderPage();
    await screen.findAllByText("Backend Engineer");
    const tabs = document.querySelector('[data-tour="pipeline-tabs"]');
    expect(tabs?.textContent).not.toContain("Evaluate");
    expect(tabs?.textContent).toContain("Filtered");
    expect(tabs?.textContent).toContain("Inbox");
  });
});

describe("JobsPage Focused Apply", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (!("CSS" in globalThis)) {
      Object.assign(globalThis, { CSS: { escape: (s: string) => s } });
    } else if (!(globalThis.CSS as { escape?: unknown }).escape) {
      (globalThis.CSS as unknown as { escape: (s: string) => string }).escape = (
        s,
      ) => s;
    }
    Element.prototype.scrollIntoView = vi.fn();
  });

  it("keeps Focused Apply out of the Inbox header (FAB owns cross-tab entry)", async () => {
    mocks.jobs.mockResolvedValue({
      jobs: JOBS,
      counts: { ...COUNTS, inbox: 2, ready: 2 },
    });
    renderPage({ status: "inbox", onFocusedApply: vi.fn() });
    await screen.findAllByText("Backend Engineer");
    expect(
      screen.queryByRole("button", { name: /focused apply/i }),
    ).toBeNull();
  });

  it("shows a primary Focused Apply button on Filtered and starts with ready ids", async () => {
    const user = userEvent.setup();
    const onFocusedApply = vi.fn();
    const readyJobs = [
      { ...job(10, "Acme", "SWE"), status: "ready" as const },
      { ...job(11, "Beta", "PM"), status: "ready" as const },
    ];
    mocks.jobs.mockResolvedValue({
      jobs: readyJobs,
      counts: { ...COUNTS, ready: 2 },
    });

    renderPage({ status: "ready", onFocusedApply });

    const button = await screen.findByRole("button", {
      name: /focused apply \(2\)/i,
    });
    expect(button).toBeEnabled();
    await user.click(button);

    await waitFor(() =>
      expect(onFocusedApply).toHaveBeenCalledWith([10, 11]),
    );
  });

  it("from Inbox, F starts Focused Apply over ready jobs", async () => {
    const user = userEvent.setup();
    const onFocusedApply = vi.fn();
    const readyJobs = [
      { ...job(10, "Acme", "SWE"), status: "ready" as const },
      { ...job(11, "Beta", "PM"), status: "ready" as const },
    ];
    mocks.jobs.mockImplementation(async (status?: string) => {
      if (status === "ready") {
        return {
          jobs: readyJobs,
          counts: { ...COUNTS, inbox: 2, ready: 2 },
        };
      }
      return {
        jobs: JOBS,
        counts: { ...COUNTS, inbox: 2, ready: 2 },
      };
    });

    renderPage({ status: "inbox", onFocusedApply });
    await screen.findAllByText("Backend Engineer");
    await user.keyboard("f");

    await waitFor(() =>
      expect(onFocusedApply).toHaveBeenCalledWith([10, 11]),
    );
    expect(mocks.jobs).toHaveBeenCalledWith("ready");
  });

  it("keeps Apply selected disabled on Inbox until jobs are checked", async () => {
    mocks.jobs.mockResolvedValue({
      jobs: JOBS,
      counts: { ...COUNTS, inbox: 2, ready: 2 },
    });
    renderPage({ status: "inbox", onFocusedApply: vi.fn() });
    const button = await screen.findByRole("button", { name: /^apply selected$/i });
    expect(button).toBeDisabled();
  });

  it("starts Apply selected with checked Inbox ids", async () => {
    const user = userEvent.setup();
    const onFocusedApply = vi.fn();
    mocks.jobs.mockResolvedValue({
      jobs: JOBS,
      counts: { ...COUNTS, inbox: 2, ready: 2 },
    });
    renderPage({ status: "inbox", onFocusedApply });

    await user.click(
      await screen.findByRole("checkbox", { name: "Select Designer" }),
    );
    const button = screen.getByRole("button", { name: /apply selected \(1\)/i });
    expect(button).toBeEnabled();
    await user.click(button);

    await waitFor(() =>
      expect(onFocusedApply).toHaveBeenCalledWith([2], "selected"),
    );
  });
});

describe("JobsPage auto-filter", () => {
  const autoFilterJobs = [
    job(1, "Acme", "Backend Engineer"),
    job(2, "Beta", "Marketing Intern"),
    job(3, "Gamma", "Product Manager"),
    job(4, "Delta", "Platform Engineer"),
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    if (!("CSS" in globalThis)) {
      Object.assign(globalThis, { CSS: { escape: (s: string) => s } });
    } else if (!(globalThis.CSS as { escape?: unknown }).escape) {
      (globalThis.CSS as unknown as { escape: (s: string) => string }).escape = (
        s,
      ) => s;
    }
    Element.prototype.scrollIntoView = vi.fn();
    mocks.jobs.mockResolvedValue({
      jobs: autoFilterJobs,
      counts: { ...COUNTS, inbox: 4 },
    });
    mocks.runAutoFilterStream.mockImplementation(async (_body, onEvent) => {
      onEvent({
        type: "done",
        result: {
          movedSkip: 2,
          movedReady: 1,
          left: 1,
          results: [
            { suggest: "leave" },
            { suggest: "skip" },
            { suggest: "skip" },
            { suggest: "ready" },
          ],
        },
      });
    });
  });

  it("applies skip and filtered moves without a confirmation dialog", async () => {
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Auto-filter" }));

    expect(mocks.runAutoFilterStream).toHaveBeenCalledWith(
      { urls: undefined, apply: true },
      expect.any(Function),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      await screen.findByText(
        "Auto-filtered 4: skipped 2, moved 1 to Filtered, left 1 in inbox.",
      ),
    ).toBeInTheDocument();
    expect(mocks.runBulkStatusStream).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.jobs.mock.calls.length).toBeGreaterThan(1));
  });

  it("reports when no evaluated inbox jobs were in scope", async () => {
    mocks.runAutoFilterStream.mockImplementation(async (_body, onEvent) => {
      onEvent({
        type: "done",
        result: { movedSkip: 0, movedReady: 0, left: 0, results: [] },
      });
    });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Auto-filter" }));

    expect(
      await screen.findByText("Auto-filter ran with no evaluated inbox jobs."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
