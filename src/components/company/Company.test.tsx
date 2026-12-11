import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanyDetail, CompanyJob } from "@/api";
import { api } from "@/api";
import { CompanyJobs } from "./CompanyJobs";
import { CompanySettingsDialog } from "./CompanySettingsDialog";

// Radix's Switch measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

vi.mock("@/api", async (orig) => {
  const actual = await orig<typeof import("@/api")>();
  return {
    ...actual,
    api: {
      ...actual.api,
      upsertCompany: vi.fn(),
      blacklistCompany: vi.fn(),
    },
  };
});

const job = (over: Partial<CompanyJob>): CompanyJob => ({
  line: 1,
  done: false,
  url: "https://jobs.example.com/x",
  company: "Acme",
  role: "Engineer",
  status: "inbox",
  ...over,
});

describe("CompanyJobs", () => {
  const jobs = [
    job({ id: 1, role: "Backend Engineer", score: 3.2 }),
    job({ id: 2, role: "Frontend Engineer", score: 4.6, verdict: "Great match" }),
    job({ id: 3, role: "Data Engineer", status: "applied", appliedAt: "2026-12-01T12:00:00Z" }),
    job({ id: 4, role: "Designer", status: "skip" }),
  ];

  it("opens on the Open tab, best fit first, with counts", () => {
    render(<CompanyJobs jobs={jobs} />);
    expect(screen.getByRole("tab", { name: /Open\s*2/ })).toHaveAttribute("aria-selected", "true");
    const titles = screen.getAllByRole("link", { name: /Engineer/ }).map((a) => a.textContent);
    expect(titles.filter((t) => t && !t.startsWith("Open"))).toEqual([
      "Frontend Engineer",
      "Backend Engineer",
    ]);
    expect(screen.getByText("Great match")).toBeInTheDocument();
  });

  it("switches tabs and searches", async () => {
    const user = userEvent.setup();
    render(<CompanyJobs jobs={jobs} />);
    await user.click(screen.getByRole("tab", { name: /Applied/ }));
    expect(screen.getByText("Data Engineer")).toBeInTheDocument();
    expect(screen.queryByText("Backend Engineer")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: /All/ }));
    await user.type(screen.getByLabelText("Search roles"), "design");
    expect(screen.getByText("Designer")).toBeInTheDocument();
    expect(screen.queryByText("Data Engineer")).not.toBeInTheDocument();

    await user.clear(screen.getByLabelText("Search roles"));
    await user.type(screen.getByLabelText("Search roles"), "zzz");
    expect(screen.getByText("No matches")).toBeInTheDocument();
  });

  it("starts on Applied when nothing is open", () => {
    render(<CompanyJobs jobs={[job({ id: 9, role: "Done", status: "applied" })]} />);
    expect(screen.getByRole("tab", { name: /Applied/ })).toHaveAttribute("aria-selected", "true");
  });
});

describe("CompanySettingsDialog", () => {
  const defaults = { lifetimeLimit: 3, periodLimit: null, periodDays: 30 };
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
    counts: {},
    atLimit: false,
    bestScore: null,
    defaults,
    jobs: [],
    history: [],
    activity: [],
  } as unknown as CompanyDetail;

  beforeEach(() => {
    vi.mocked(api.upsertCompany).mockReset();
    vi.mocked(api.upsertCompany).mockResolvedValue({ company });
  });

  function open(onSaved = vi.fn(), c: CompanyDetail | null = company) {
    render(
      <CompanySettingsDialog
        open
        onOpenChange={vi.fn()}
        company={c}
        defaults={defaults}
        onSaved={onSaved}
      />,
    );
    return onSaved;
  }

  it("saves 'use default' without sending limits", async () => {
    const user = userEvent.setup();
    const onSaved = open();
    await user.type(screen.getByLabelText("Website"), "acme.com");
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    const body = vi.mocked(api.upsertCompany).mock.calls[0][0];
    expect(body).toMatchObject({
      slug: "acme",
      website: "https://acme.com/",
      useDefaults: true,
    });
    expect(body).not.toHaveProperty("lifetimeLimit");
    expect(onSaved).toHaveBeenCalled();
  });

  it("sends custom limits and validates them", async () => {
    const user = userEvent.setup();
    open();
    await user.click(screen.getByRole("radio", { name: /Custom for this company/ }));
    const lifetime = screen.getByLabelText("Lifetime cap");
    await user.clear(lifetime);
    await user.type(lifetime, "0");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Lifetime cap must be/);
    expect(api.upsertCompany).not.toHaveBeenCalled();

    await user.clear(lifetime);
    await user.type(lifetime, "2");
    await user.type(screen.getByLabelText("Period cap"), "1");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(vi.mocked(api.upsertCompany).mock.calls[0][0]).toMatchObject({
      useDefaults: false,
      lifetimeLimit: 2,
      periodLimit: 1,
      periodDays: 30,
    });
  });

  it("rejects invalid links before calling the API", async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByLabelText("Website"), "javascript:alert(1)");
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/valid http/);
    expect(api.upsertCompany).not.toHaveBeenCalled();
  });

  it("requires a name when tracking a new company", async () => {
    const user = userEvent.setup();
    open(vi.fn(), null);
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Track company" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Enter a company name");
    await user.type(screen.getByLabelText("Name"), "New Co");
    await user.click(within(dialog).getByRole("button", { name: "Track company" }));
    expect(vi.mocked(api.upsertCompany).mock.calls[0][0]).toMatchObject({
      name: "New Co",
      useDefaults: true,
    });
  });

  it("asks for confirmation before blacklisting", async () => {
    const user = userEvent.setup();
    vi.mocked(api.blacklistCompany).mockResolvedValue({
      company: { ...company, blacklisted: true },
    });
    const onSaved = open();
    await user.click(screen.getByRole("button", { name: "Blacklist" }));
    expect(api.blacklistCompany).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Yes, blacklist" }));
    expect(api.blacklistCompany).toHaveBeenCalledWith("acme", true);
    expect(onSaved).toHaveBeenCalled();
  });
});
