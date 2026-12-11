import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ portals: vi.fn(), updateFilters: vi.fn() }));

vi.mock("../api", () => ({
  api: { portals: mocks.portals, updateFilters: mocks.updateFilters },
}));

import { act } from "@testing-library/react";
import { emitDataChanged } from "@/lib/data-events";
import { PreferencesPage } from "./PreferencesPage";

const base = {
  tracked_companies: [],
  job_boards: [],
  title_filter: { positive: ["Engineer"], negative: ["Intern"], seniority_boost: ["Senior"] },
  location_filter: { allow: ["Remote"], always_allow: [], block: [] },
  salary_filter: { min: 120000, currency: "USD" },
  max_posting_age_days: 30,
};

beforeEach(() => {
  mocks.portals.mockReset();
  mocks.updateFilters.mockReset();
  mocks.portals.mockResolvedValue(base);
  mocks.updateFilters.mockResolvedValue(base);
});

describe("PreferencesPage", () => {
  it("loads saved filters", async () => {
    render(<PreferencesPage />);
    expect(await screen.findByText("Engineer")).toBeTruthy();
    expect(screen.getByText("Intern")).toBeTruthy();
    expect(screen.getByText("Remote")).toBeTruthy();
    expect((screen.getByLabelText(/minimum salary/i) as HTMLInputElement).value).toBe("120000");
  });

  it("autosaves edits and keeps untouched filter fields", async () => {
    const user = userEvent.setup();
    render(<PreferencesPage />);
    await screen.findByText("Engineer");
    const salary = screen.getByLabelText(/minimum salary/i);
    await user.clear(salary);
    await user.type(salary, "150000");
    await waitFor(() => expect(mocks.updateFilters).toHaveBeenCalled(), { timeout: 3000 });
    const body = mocks.updateFilters.mock.lastCall![0];
    expect(body.salary_filter).toMatchObject({ min: 150000, currency: "USD" });
    expect(body.title_filter).toMatchObject({
      positive: ["Engineer"],
      negative: ["Intern"],
      seniority_boost: ["Senior"],
    });
    expect(body.max_posting_age_days).toBe(30);
  });

  it("quick-adds a suggestion", async () => {
    const user = userEvent.setup();
    render(<PreferencesPage />);
    await screen.findByText("Engineer");
    await user.click(screen.getByRole("button", { name: "+ Staff" }));
    await waitFor(() => expect(mocks.updateFilters).toHaveBeenCalled(), { timeout: 3000 });
    expect(mocks.updateFilters.mock.lastCall![0].title_filter.seniority_boost).toEqual([
      "Senior",
      "Staff",
    ]);
  });

  it("shows changes made by the assistant live, without a reload", async () => {
    render(<PreferencesPage />);
    await screen.findByText("Engineer");
    mocks.portals.mockResolvedValue({
      ...base,
      title_filter: { ...base.title_filter, positive: ["Engineer", "Data Scientist"] },
      location_filter: { allow: ["Remote", "Boston"], always_allow: [], block: [] },
      salary_filter: { min: 140000, currency: "USD" },
    });
    act(() => emitDataChanged("preferences"));
    expect(await screen.findByText("Data Scientist")).toBeTruthy();
    expect(screen.getByText("Boston")).toBeTruthy();
    expect((screen.getByLabelText(/minimum salary/i) as HTMLInputElement).value).toBe("140000");
  });

  it("drops a queued edit instead of overwriting the assistant's change", async () => {
    const user = userEvent.setup();
    render(<PreferencesPage />);
    await screen.findByText("Engineer");
    await user.type(screen.getByLabelText(/max posting age/i), "5");
    mocks.portals.mockResolvedValue({ ...base, max_posting_age_days: 7 });
    act(() => emitDataChanged("preferences"));
    await waitFor(() =>
      expect((screen.getByLabelText(/max posting age/i) as HTMLInputElement).value).toBe("7"),
    );
    await new Promise((r) => setTimeout(r, 1000));
    expect(mocks.updateFilters).not.toHaveBeenCalled();
  });
});
