import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyProfile } from "../api";

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  portals: vi.fn(),
  updateProfile: vi.fn(),
  setOnboardingStep: vi.fn(),
  completeOnboarding: vi.fn(),
  cvs: vi.fn(),
}));

vi.mock("@/api", async (orig) => {
  const actual = await orig<typeof import("../api")>();
  return { ...actual, api: { ...actual.api, ...mocks } };
});

import { OnboardingWizard } from "./OnboardingWizard";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
  mocks.profile.mockResolvedValue({ profile: emptyProfile(), onboardingCompleted: false, onboardingStep: 0 });
  mocks.portals.mockResolvedValue({ tracked_companies: [], job_boards: [] });
  mocks.setOnboardingStep.mockResolvedValue({});
  mocks.cvs.mockResolvedValue({ cvs: [] });
  mocks.updateProfile.mockImplementation(async (p) => ({
    profile: p,
    onboardingCompleted: false,
  }));
});

describe("OnboardingWizard", () => {
  it("walks forward, saves the profile and remembers progress", async () => {
    const user = userEvent.setup();
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await user.click(await screen.findByRole("button", { name: /get started/i }));
    expect(await screen.findByText(/add your cv/i)).toBeTruthy();
    expect(mocks.setOnboardingStep).toHaveBeenLastCalledWith(1);

    await user.click(screen.getByRole("button", { name: /skip/i }));
    const first = await screen.findByLabelText(/first name/i);
    await user.type(first, "Ada");
    await user.click(screen.getByRole("button", { name: /continue/i }));
    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalled());
    expect(mocks.updateProfile.mock.calls[0][0].firstName).toBe("Ada");
    expect(await screen.findByText(/work authorization/i)).toBeTruthy();
    expect(mocks.setOnboardingStep).toHaveBeenLastCalledWith(3);
  });

  it("resumes at the saved step", async () => {
    mocks.profile.mockResolvedValue({
      profile: emptyProfile(),
      onboardingCompleted: false,
      onboardingStep: 2,
    });
    render(<OnboardingWizard onComplete={vi.fn()} />);
    expect(await screen.findByLabelText(/first name/i)).toBeTruthy();
  });

  it("finishes with the chosen follow-ups", async () => {
    const user = userEvent.setup();
    const onComplete = vi.fn();
    mocks.profile.mockResolvedValue({
      profile: emptyProfile(),
      onboardingCompleted: false,
      onboardingStep: 7,
    });
    mocks.completeOnboarding.mockResolvedValue({ profile: emptyProfile(), onboardingCompleted: true });
    render(<OnboardingWizard onComplete={onComplete} />);
    await user.click(await screen.findByRole("checkbox", { name: /show me around/i }));
    await user.click(screen.getByRole("button", { name: /enter project x/i }));
    await waitFor(() =>
      expect(onComplete).toHaveBeenCalledWith(expect.anything(), { startTour: false, startScan: true }),
    );
  });
});
