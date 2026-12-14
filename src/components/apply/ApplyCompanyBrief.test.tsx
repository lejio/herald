import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanyDetail, InboxJob } from "@/api";
import { api } from "@/api";
import { ApplyCompanyBrief } from "./ApplyCompanyBrief";

vi.mock("@/api", async (orig) => {
  const actual = await orig<typeof import("@/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      upsertCompany: vi.fn(),
    },
  };
});

function job(over: Partial<InboxJob> = {}): InboxJob {
  return {
    id: 7,
    line: 7,
    done: false,
    status: "inbox",
    url: "https://jobs.example.com/7",
    company: "Acme",
    role: "Backend Engineer",
    ...over,
  };
}

const company = {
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
    applied: 1,
    interview: 0,
    rejected: 0,
    accepted: 0,
    skip: 0,
    lifetimeApplied: 1,
    periodApplied: 0,
  },
  atLimit: false,
  bestScore: 4.2,
  lastApplied: "2026-12-01T12:00:00Z",
  appliedAts: ["2026-12-01T12:00:00Z"],
  undatedApplied: 0,
  defaults: { lifetimeLimit: 3, periodLimit: null, periodDays: 30 },
  jobs: [
    {
      id: 7,
      line: 7,
      done: false,
      status: "inbox",
      url: "https://jobs.example.com/7",
      company: "Acme",
      role: "Backend Engineer",
      score: 4.2,
    },
    {
      id: 8,
      line: 8,
      done: true,
      status: "applied",
      url: "https://jobs.example.com/8",
      company: "Acme",
      role: "Staff Engineer",
      appliedAt: "2026-12-01T12:00:00Z",
    },
  ],
  history: [],
  activity: [],
} as unknown as CompanyDetail;

describe("ApplyCompanyBrief", () => {
  beforeEach(() => {
    vi.mocked(api.upsertCompany).mockReset();
    vi.mocked(api.upsertCompany).mockResolvedValue({ company });
  });

  it("shows empty state when the job has no company", () => {
    render(<ApplyCompanyBrief job={job({ company: "" })} />);
    expect(screen.getByText(/no company listed/i)).toBeInTheDocument();
    expect(api.upsertCompany).not.toHaveBeenCalled();
  });

  it("loads company detail and renders heatmap + roles", async () => {
    render(<ApplyCompanyBrief job={job()} />);

    await waitFor(() =>
      expect(api.upsertCompany).toHaveBeenCalledWith({ name: "Acme", tracked: true }),
    );
    expect(await screen.findByText("Acme")).toBeInTheDocument();
    expect(screen.getByText(/2 roles tracked/i)).toBeInTheDocument();
    expect(screen.getByText("Open roles")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: /applications per day for the last 12 weeks/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^roles$/i })).toBeInTheDocument();
    expect(screen.getByText("Backend Engineer")).toBeInTheDocument();
  });

  it("shows an error when the company fails to load", async () => {
    vi.mocked(api.upsertCompany).mockRejectedValue(new Error("bridge down"));
    render(<ApplyCompanyBrief job={job()} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(/bridge down/i);
  });
});
