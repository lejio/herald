import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  resumeInfo: vi.fn(),
  uploadResume: vi.fn(),
  deleteResume: vi.fn(),
}));

vi.mock("@/api", () => ({ api: mocks }));

import { ResumeSettings, bytesToBase64 } from "./ResumeSettings";

beforeEach(() => {
  Object.values(mocks).forEach((m) => m.mockReset());
});

describe("bytesToBase64", () => {
  it("encodes small and chunk-spanning inputs", () => {
    expect(bytesToBase64(new TextEncoder().encode("hello"))).toBe("aGVsbG8=");
    const big = new Uint8Array(0x8000 * 2 + 5).fill(65);
    expect(atob(bytesToBase64(big))).toBe("A".repeat(big.length));
  });
});

describe("ResumeSettings", () => {
  it("shows when no resume is saved", async () => {
    mocks.resumeInfo.mockResolvedValue({ resume: null });
    render(<ResumeSettings />);
    expect(await screen.findByText(/no resume saved yet/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /choose resume/i })).toBeTruthy();
  });

  it("uploads the chosen file as base64", async () => {
    const user = userEvent.setup();
    mocks.resumeInfo.mockResolvedValue({ resume: null });
    mocks.uploadResume.mockResolvedValue({
      resume: { name: "cv.pdf", mime: "application/pdf", size: 5, updatedAt: "now" },
    });
    render(<ResumeSettings />);
    await screen.findByText(/no resume saved yet/i);
    const file = new File(["hello"], "cv.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText(/resume file/i), file);
    await waitFor(() => expect(mocks.uploadResume).toHaveBeenCalledWith("cv.pdf", "aGVsbG8="));
    expect(await screen.findByText("cv.pdf")).toBeTruthy();
    expect(screen.getByRole("button", { name: /replace resume/i })).toBeTruthy();
  });

  it("removes the saved resume", async () => {
    const user = userEvent.setup();
    mocks.resumeInfo.mockResolvedValue({
      resume: { name: "cv.pdf", mime: "application/pdf", size: 2048, updatedAt: "now" },
    });
    mocks.deleteResume.mockResolvedValue({ resume: null });
    render(<ResumeSettings />);
    expect(await screen.findByText("cv.pdf")).toBeTruthy();
    expect(screen.getByText("2 KB")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /remove/i }));
    expect(await screen.findByText(/no resume saved yet/i)).toBeTruthy();
  });

  it("surfaces upload errors", async () => {
    const user = userEvent.setup();
    mocks.resumeInfo.mockResolvedValue({ resume: null });
    mocks.uploadResume.mockRejectedValue(new Error("Resume must be a PDF, Word, RTF or text file."));
    render(<ResumeSettings />);
    await screen.findByText(/no resume saved yet/i);
    await user.upload(
      screen.getByLabelText(/resume file/i),
      new File(["x"], "cv.pdf", { type: "application/pdf" }),
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/must be a pdf/i);
  });
});
