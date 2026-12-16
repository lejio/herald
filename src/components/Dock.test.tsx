import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { Dock } from "./Dock";

function setup(over: Partial<Parameters<typeof Dock>[0]> = {}) {
  const onGo = vi.fn();
  const onPalette = vi.fn();
  render(
    <Dock
      visible
      active="pipeline"
      inboxCount={12}
      displayName="Ada Lovelace"
      onGo={onGo}
      onPalette={onPalette}
      {...over}
    />,
  );
  return { onGo, onPalette };
}

describe("Dock", () => {
  it("navigates to each destination", async () => {
    const user = userEvent.setup();
    const { onGo, onPalette } = setup();
    await user.click(screen.getByRole("button", { name: "Discover" }));
    await user.click(screen.getByRole("button", { name: "Sources" }));
    await user.click(screen.getByRole("button", { name: "Profile" }));
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(onGo.mock.calls.map((c) => c[0])).toEqual([
      "discover",
      "sources",
      "profile",
      "settings",
    ]);
    await user.click(screen.getByRole("button", { name: /command palette/i }));
    expect(onPalette).toHaveBeenCalled();
  });

  it("marks the active page and shows the inbox count", () => {
    setup();
    expect(screen.getByRole("button", { name: "Pipeline" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByText("12")).toBeTruthy();
  });

  it("keeps Profile active while editing job preferences", () => {
    setup({ active: "preferences" });
    expect(screen.getByRole("button", { name: "Profile" }).getAttribute("aria-current")).toBe("page");
    expect(screen.queryByRole("button", { name: "Preferences" })).toBeNull();
  });

  it("is not rendered in apply mode", () => {
    setup({ visible: false });
    expect(screen.queryByRole("navigation", { name: "Primary" })).toBeNull();
  });
});
