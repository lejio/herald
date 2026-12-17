import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplySession, CvInfo, InboxJob } from "../api";
import { emptyProfile } from "../api";

const driver = vi.hoisted(() => ({
  embedded: true,
  start: vi.fn(),
  close: vi.fn(),
  setField: vi.fn(),
  focusField: vi.fn(),
  fillFromProfile: vi.fn(),
  submit: vi.fn(),
  uploadResume: vi.fn(),
  listFieldOptions: vi.fn(),
  input: vi.fn(),
  stream: vi.fn(),
  setBounds: vi.fn(),
  setVisible: vi.fn(),
}));

const mocks = vi.hoisted(() => ({
  jobs: vi.fn(),
  profile: vi.fn(),
  cvs: vi.fn(),
  setJobStatus: vi.fn(),
  planApplyAnswers: vi.fn(),
  updateProfile: vi.fn(),
  jobDetail: vi.fn(),
  getJobEvaluation: vi.fn(),
  upsertCompany: vi.fn(),
}));

vi.mock("@/lib/apply-driver", () => ({ createApplyDriver: () => driver }));
vi.mock("@/lib/apply-window", () => ({ currentPlacement: vi.fn() }));
vi.mock("@/api", async (orig) => {
  const actual = await orig<typeof import("../api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      jobs: mocks.jobs,
      profile: mocks.profile,
      cvs: mocks.cvs,
      setJobStatus: mocks.setJobStatus,
      planApplyAnswers: mocks.planApplyAnswers,
      updateProfile: mocks.updateProfile,
      jobDetail: mocks.jobDetail,
      getJobEvaluation: mocks.getJobEvaluation,
      upsertCompany: mocks.upsertCompany,
    },
  };
});

import { ApplyMode } from "./ApplyMode";

function job(id: number, status: InboxJob["status"] = "inbox"): InboxJob {
  return {
    id,
    line: id,
    done: false,
    status,
    url: `https://jobs.example.com/${id}`,
    company: "Acme",
    role: id === 7 ? "Backend Engineer" : "Designer",
  };
}

function cv(id: string, label: string, isDefault = false): CvInfo {
  return {
    id,
    label,
    fileName: `${label}.pdf`,
    mime: "application/pdf",
    size: 10,
    createdAt: "",
    updatedAt: "",
    isDefault,
    favourite: true,
    tags: [],
    kind: "uploaded",
    origin: null,
  };
}

function makeSession(over: Partial<ApplySession> = {}): ApplySession {
  return {
    id: "native-1",
    jobId: 7,
    url: "https://jobs.example.com/7",
    pageUrl: "https://jobs.example.com/7",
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

function renderMode(props: Partial<Parameters<typeof ApplyMode>[0]> = {}) {
  return render(<ApplyMode jobId="7" onExit={() => {}} {...props} />);
}

beforeEach(() => {
  localStorage.clear();
  Object.values(driver).forEach((m) => {
    if (typeof m === "function" && "mockReset" in m) (m as ReturnType<typeof vi.fn>).mockReset();
  });
  Object.values(mocks).forEach((m) => m.mockReset());
  driver.start.mockResolvedValue({ session: makeSession() });
  driver.close.mockResolvedValue(undefined);
  driver.stream.mockImplementation(() => new Promise(() => {}));
  driver.setBounds.mockResolvedValue(undefined);
  driver.setVisible.mockResolvedValue(undefined);
  driver.focusField.mockImplementation(async () => ({ session: makeSession() }));
  driver.listFieldOptions.mockImplementation(async () => ({ session: makeSession() }));
  mocks.jobs.mockResolvedValue({
    jobs: [job(7), job(8)],
    counts: {
      inbox: 2,
      evaluate: 0,
      ready: 0,
      applied: 0,
      interview: 0,
      rejected: 0,
      accepted: 0,
      skip: 0,
    },
  });
  mocks.profile.mockResolvedValue({
    profile: emptyProfile(),
    onboardingCompleted: true,
  });
  mocks.cvs.mockResolvedValue({ cvs: [cv("a", "General", true), cv("b", "Backend")] });
  mocks.planApplyAnswers.mockResolvedValue({ answers: {}, skipped: [] });
  mocks.updateProfile.mockImplementation(async (patch) => ({
    profile: { ...emptyProfile(), ...patch },
    onboardingCompleted: true,
  }));
  mocks.jobDetail.mockResolvedValue({
    detail: {
      jobId: 7,
      state: "ok",
      sections: [
        {
          id: "desc",
          key: "description",
          title: "Description",
          collapsed: false,
          blocks: [{ type: "p", text: "Build great products." }],
        },
      ],
      facts: {},
      source: null,
      evidence: null,
      fetchedAt: "2026-01-01T00:00:00.000Z",
    },
  });
  mocks.getJobEvaluation.mockResolvedValue({ evaluation: null });
  mocks.upsertCompany.mockResolvedValue({
    company: {
      id: 1,
      name: "Acme",
      slug: "acme",
      website: "",
      careersUrl: "",
      notes: "",
      aliases: [],
      tracked: true,
      useDefaults: true,
      lifetimeLimit: 3,
      periodLimit: null,
      periodDays: 30,
      customLimits: { lifetimeLimit: 3, periodLimit: null, periodDays: 30 },
      blacklisted: false,
      counts: {
        inbox: 1,
        applied: 0,
        interview: 0,
        rejected: 0,
        accepted: 0,
        skip: 0,
        lifetimeApplied: 0,
        periodApplied: 0,
      },
      atLimit: false,
      bestScore: null,
      appliedAts: [],
      undatedApplied: 0,
      defaults: { lifetimeLimit: 3, periodLimit: null, periodDays: 30 },
      jobs: [],
      history: [],
      activity: [],
    },
  });
});

async function waitForAssistReady() {
  return screen.findByRole("button", { name: /^fill$/i });
}

describe("ApplyMode", () => {
  it("shows the page placeholder beside an assist rail and opens with its bounds", async () => {
    renderMode();
    expect(await screen.findByRole("complementary", { name: /application assistant/i })).toBeTruthy();
    expect(screen.getByTestId("apply-webview")).toBeTruthy();
    await waitForAssistReady();
    expect(driver.start).toHaveBeenCalledWith(
      { id: 7, url: "https://jobs.example.com/7", role: "Backend Engineer" },
      expect.objectContaining({
        bounds: expect.objectContaining({ x: expect.any(Number), width: expect.any(Number) }),
      }),
    );
    expect(screen.getAllByText("Backend Engineer").length).toBeGreaterThan(0);
    expect(screen.queryByRole("tab", { name: /^assist$/i })).toBeNull();
    expect(screen.getByRole("tab", { name: /^answers$/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^job$/i })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^company$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^fill$/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^applied$/i })).toBeTruthy();
    expect(screen.getByText(/^resume$/i)).toBeTruthy();
    const cvSelect = screen.getByLabelText(/choose cv/i);
    expect(cvSelect).toBeTruthy();
    expect(Array.from(cvSelect.querySelectorAll("option")).some((o) => /upload new/i.test(o.textContent || ""))).toBe(
      true,
    );
    expect(screen.queryByRole("button", { name: /next field/i })).toBeNull();
    expect(screen.queryByText(/required left/i)).toBeNull();
  });

  it("reports a missing job", async () => {
    mocks.jobs.mockResolvedValue({ jobs: [], counts: {} });
    renderMode();
    expect((await screen.findByRole("alert")).textContent).toMatch(/no longer exists/i);
    expect(driver.start).not.toHaveBeenCalled();
  });

  it("Fill attaches the CV chosen in the picker", async () => {
    const user = userEvent.setup();
    driver.fillFromProfile.mockResolvedValue({ session: makeSession(), filled: 0 });
    driver.uploadResume.mockResolvedValue({
      session: makeSession({
        fields: [
          { index: 0, kind: "text", label: "First name", name: "first", required: true, value: "" },
          { index: 1, kind: "file", label: "Resume/CV", name: "resume", required: true, value: "Backend.pdf" },
        ],
      }),
    });
    renderMode();
    await waitForAssistReady();
    await user.selectOptions(await screen.findByLabelText(/choose cv/i), "b");
    await user.click(screen.getByRole("button", { name: /^fill$/i }));
    await waitFor(() => expect(driver.uploadResume).toHaveBeenCalledWith("native-1", 1, "b"));
  });

  it("Answers and Job tabs show the answer bank and job description", async () => {
    const user = userEvent.setup();
    renderMode();
    await waitForAssistReady();

    expect(await screen.findByTestId("apply-answer-bank")).toBeTruthy();
    expect(screen.getByRole("button", { name: /add answer/i })).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: /^job$/i }));
    expect(await screen.findByTestId("apply-job-brief")).toBeTruthy();
    expect(await screen.findByText(/build great products/i)).toBeTruthy();
    expect(mocks.jobDetail).toHaveBeenCalledWith(7, false);
  });

  it("shows the saved evaluation in its own tab", async () => {
    const user = userEvent.setup();
    mocks.getJobEvaluation.mockResolvedValue({ evaluation: {
      id: 3, jobId: 7, score: 3.9, action: "Consider", verdict: "Eligibility needs confirmation",
      summary: {
        requirementMatches: [{ requirement: "Go APIs", priority: "required", match: "matched", jdEvidence: "Go required", candidateEvidence: "Acme API work" }],
        eligibility: "needs_confirmation", eligibilityReason: "Confirm program access",
        confidence: "Medium", confidenceReason: "Clearance policy unstated",
      },
      reportMd: "# Acme evaluation",
    } });
    renderMode();
    await waitForAssistReady();
    await user.click(screen.getByRole("tab", { name: /^evaluation$/i }));
    expect(await screen.findByText(/Go APIs/)).toBeTruthy();
    expect(screen.getByText(/Confirm program access/)).toBeTruthy();
    expect(screen.getByText(/Clearance policy unstated/)).toBeTruthy();
    expect(mocks.getJobEvaluation).toHaveBeenCalledWith(7);
  });

  it("Applied marks the job without submitting", async () => {
    const user = userEvent.setup();
    const onApplyNext = vi.fn();
    mocks.setJobStatus.mockResolvedValue({
      job: job(7, "applied"),
      counts: { ready: 1 },
    });
    renderMode({
      onApplyNext,
      applyRun: { jobIds: [7, 8], startedAt: "2026-01-01T00:00:00.000Z" },
    });
    await waitForAssistReady();
    await user.click(screen.getByRole("button", { name: /applied · next/i }));
    await waitFor(() =>
      expect(mocks.setJobStatus).toHaveBeenCalledWith(7, { status: "applied", force: false }),
    );
    expect(onApplyNext).toHaveBeenCalledWith(8);
    expect(driver.submit).not.toHaveBeenCalled();
  });

  it("fills from profile then drafts remaining answers", async () => {
    const user = userEvent.setup();
    driver.fillFromProfile.mockResolvedValue({ session: makeSession(), filled: 1 });
    mocks.planApplyAnswers.mockResolvedValue({ answers: {}, skipped: [] });
    renderMode();
    await waitForAssistReady();
    await user.click(screen.getByRole("button", { name: /^fill$/i }));
    await waitFor(() => expect(driver.fillFromProfile).toHaveBeenCalled());
    await waitFor(() => expect(mocks.planApplyAnswers).toHaveBeenCalled());
    expect(await screen.findByText(/filled 1 field/i)).toBeTruthy();
  });

  it("requires confirmation before submitting", async () => {
    const user = userEvent.setup();
    driver.submit.mockResolvedValue({
      session: makeSession({
        status: "submitted",
        submitResult: { outcome: "submitted", message: "done" },
      }),
    });
    renderMode();
    await waitForAssistReady();
    await user.click(screen.getByRole("button", { name: /submit application/i }));
    expect(driver.submit).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /confirm submit/i }));
    await waitFor(() =>
      expect(driver.submit).toHaveBeenCalledWith("native-1", { confirm: true, force: true }),
    );
  });

  it("offers to mark applied and move to the next job after submitting", async () => {
    const user = userEvent.setup();
    const onApplyNext = vi.fn();
    const onInboxCountChange = vi.fn();
    mocks.setJobStatus.mockResolvedValue({ job: job(7, "applied"), counts: {} });
    driver.submit.mockResolvedValue({
      session: makeSession({
        status: "submitted",
        submitResult: { outcome: "submitted", message: "done" },
      }),
    });
    renderMode({ onApplyNext, onInboxCountChange });
    await waitForAssistReady();
    await user.click(screen.getByRole("button", { name: /submit application/i }));
    await user.click(screen.getByRole("button", { name: /confirm submit/i }));

    await user.click(await screen.findByRole("button", { name: /mark as applied/i }));
    await waitFor(() =>
      expect(mocks.setJobStatus).toHaveBeenCalledWith(7, { status: "applied", force: false }),
    );
    expect(await screen.findByText(/marked as applied/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /next job/i }));
    expect(onApplyNext).toHaveBeenCalledWith(8);
  });

  it("in Focused Apply, Mark as applied advances to the next job", async () => {
    const user = userEvent.setup();
    const onApplyNext = vi.fn();
    const onRunComplete = vi.fn();
    const onExit = vi.fn();
    mocks.setJobStatus.mockResolvedValue({
      job: job(7, "applied"),
      counts: { ready: 1 },
    });
    driver.submit.mockResolvedValue({
      session: makeSession({
        status: "submitted",
        submitResult: { outcome: "submitted", message: "done" },
      }),
    });
    renderMode({
      onApplyNext,
      onRunComplete,
      onExit,
      applyRun: { jobIds: [7, 8, 9], startedAt: "2026-01-01T00:00:00.000Z" },
    });
    await waitForAssistReady();
    expect(screen.getByLabelText(/focused apply 1 of 3/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /submit application/i }));
    await user.click(screen.getByRole("button", { name: /confirm submit/i }));
    await user.click(
      await screen.findByRole("button", { name: /mark as applied · next/i }),
    );
    await waitFor(() => expect(onApplyNext).toHaveBeenCalledWith(8));
    expect(onRunComplete).not.toHaveBeenCalled();
    expect(onExit).not.toHaveBeenCalled();
  });

  it("labels an Inbox selection run as Apply selected", async () => {
    renderMode({
      applyRun: {
        jobIds: [7, 8],
        startedAt: "2026-01-01T00:00:00.000Z",
        kind: "selected",
      },
    });
    await waitForAssistReady();
    expect(screen.getByLabelText(/apply selected 1 of 2/i)).toBeTruthy();
  });

  it("collapses the assist rail", async () => {
    const user = userEvent.setup();
    renderMode();
    await waitForAssistReady();
    await user.click(screen.getByRole("button", { name: /hide assist panel/i }));
    expect(screen.queryByRole("complementary", { name: /application assistant/i })).toBeNull();
    expect(screen.getByTestId("apply-webview")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /show assist panel/i }));
    expect(await screen.findByRole("complementary", { name: /application assistant/i })).toBeTruthy();
  });

  it("leaves with the back button and Escape", async () => {
    const user = userEvent.setup();
    const onExit = vi.fn();
    renderMode({ onExit });
    await waitForAssistReady();
    await user.click(screen.getByRole("button", { name: /back to pipeline/i }));
    expect(onExit).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    // First Escape blurs nothing focused in a field, so it exits.
    expect(onExit.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("closes the session on unmount", async () => {
    const { unmount } = renderMode();
    await waitForAssistReady();
    unmount();
    expect(driver.close).toHaveBeenCalledWith("native-1");
  });
});
