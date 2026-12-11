import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { InboxJob, JobDetail } from "../api";
import { buildChips, JobDetailPanel } from "./JobDetailPanel";

const job: InboxJob = {
  id: 1,
  line: 0,
  done: false,
  status: "inbox",
  url: "https://jobs.example.com/1",
  company: "Acme",
  role: "Backend Engineer",
  location: "Remote - US",
  compensation: "$150k",
};

const okDetail: JobDetail = {
  jobId: 1,
  state: "ok",
  source: "fetch-jd",
  evidence: null,
  fetchedAt: new Date().toISOString(),
  facts: {
    workplace: "remote",
    employmentType: "Full-time",
    yearsExperience: { min: 3, max: 5 },
    compensation: ["$150,000 - $190,000"],
  },
  sections: [
    {
      id: "overview",
      key: "overview",
      title: "Overview",
      collapsed: false,
      blocks: [{ type: "p", text: "Build the ledger." }],
    },
    {
      id: "requirements",
      key: "requirements",
      title: "Requirements",
      collapsed: false,
      blocks: [{ type: "ul", items: ["Go", "PostgreSQL"] }],
    },
    {
      id: "legal",
      key: "legal",
      title: "Equal opportunity",
      collapsed: true,
      blocks: [{ type: "p", text: "We do not discriminate." }],
    },
  ],
};

function renderPanel(
  props: Partial<React.ComponentProps<typeof JobDetailPanel>> = {},
) {
  const handlers = {
    onClose: vi.fn(),
    onRefresh: vi.fn(),
    onSetStatus: vi.fn(),
    onEvaluate: vi.fn(),
    onRemove: vi.fn(),
  };
  const utils = render(
    <JobDetailPanel
      job={job}
      detail={okDetail}
      loading={false}
      error={null}
      busy={false}
      {...handlers}
      {...props}
    />,
  );
  return { ...utils, ...handlers };
}

describe("JobDetailPanel", () => {
  it("shows a loading skeleton while the description loads", () => {
    renderPanel({ detail: null, loading: true });
    expect(screen.getByRole("status", { name: /loading job description/i })).toBeTruthy();
  });

  it("renders sections, lists and fact chips for a loaded description", () => {
    renderPanel();
    expect(screen.getByText("Build the ledger.")).toBeTruthy();
    expect(screen.getByText("PostgreSQL")).toBeTruthy();
    const chips = screen.getByRole("list", { name: /job facts/i });
    expect(chips.textContent).toContain("Remote - US");
    expect(chips.textContent).toContain("Full-time");
    expect(chips.textContent).toContain("3–5+ yrs exp");
  });

  it("starts collapsed sections closed and toggles them open", async () => {
    const user = userEvent.setup();
    renderPanel();
    expect(screen.queryByText("We do not discriminate.")).toBeNull();
    await user.click(screen.getByRole("button", { name: /equal opportunity/i }));
    expect(screen.getByText("We do not discriminate.")).toBeTruthy();
  });

  it("shows a fallback when the description could not be fetched", async () => {
    const user = userEvent.setup();
    const { onRefresh } = renderPanel({
      detail: { ...okDetail, state: "miss", sections: [], facts: {} },
    });
    expect(screen.getByText(/couldn.t load the description/i)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(onRefresh).toHaveBeenCalled();
  });

  it("shows a closed banner with evidence", () => {
    renderPanel({
      detail: { ...okDetail, state: "closed", sections: [], facts: {}, evidence: "HTTP 404" },
    });
    expect(screen.getByText(/appears to be closed/i)).toBeTruthy();
    expect(screen.getByText("HTTP 404")).toBeTruthy();
  });

  it("shows request errors", () => {
    renderPanel({ detail: null, error: "boom" });
    expect(screen.getByRole("alert").textContent).toBe("boom");
  });

  it("wires close and action buttons", async () => {
    const user = userEvent.setup();
    const { onClose, onSetStatus } = renderPanel();
    await user.click(screen.getByRole("button", { name: /close details/i }));
    expect(onClose).toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /^mark applied/i }));
    expect(onSetStatus).toHaveBeenCalledWith("applied");
  });

  it("opens the apply flow from the primary Apply button without changing status", async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    const { onSetStatus } = renderPanel({ onApply });
    await user.click(screen.getByRole("button", { name: /^apply/i }));
    expect(onApply).toHaveBeenCalledTimes(1);
    expect(onSetStatus).not.toHaveBeenCalled();
  });

  it("hides Apply for jobs already marked applied", () => {
    renderPanel({ onApply: vi.fn(), job: { ...job, status: "applied" } });
    expect(screen.queryByRole("button", { name: /^apply/i })).toBeNull();
  });
});

describe("buildChips", () => {
  it("dedupes parsed facts against stored job fields", () => {
    const chips = buildChips(job, okDetail.facts);
    // "Remote" workplace is already covered by the "Remote - US" location, and
    // the parsed comp is skipped because the job already has compensation.
    expect(chips).toEqual(["Remote - US", "$150k", "Full-time", "3–5+ yrs exp"]);
  });

  it("falls back to parsed compensation when the job has none", () => {
    const chips = buildChips({ ...job, compensation: undefined }, okDetail.facts);
    expect(chips).toContain("$150,000 - $190,000");
  });
});
