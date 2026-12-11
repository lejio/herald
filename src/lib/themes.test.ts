import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_DENSITY,
  DEFAULT_FONT,
  DEFAULT_PALETTE,
  PALETTES,
  applyLook,
  isDensity,
  isFont,
  isPalette,
  readDensity,
  readFont,
  readPalette,
  writePalette,
} from "./themes";

describe("themes", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("data-theme");
  });

  it("validates ids", () => {
    for (const p of PALETTES) expect(isPalette(p.id)).toBe(true);
    expect(isPalette("aurora")).toBe(false);
    expect(isPalette("neon")).toBe(false);
    expect(isDensity("compact")).toBe(true);
    expect(isDensity("huge")).toBe(false);
    expect(isFont("jakarta")).toBe(true);
    expect(isFont("comic")).toBe(false);
  });

  it("always returns mono and migrates stored palette", () => {
    expect(readPalette()).toBe(DEFAULT_PALETTE);
    expect(readDensity()).toBe(DEFAULT_DENSITY);
    expect(readFont()).toBe(DEFAULT_FONT);
    localStorage.setItem("px.palette", "forest");
    expect(readPalette()).toBe("mono");
    expect(localStorage.getItem("px.palette")).toBe("mono");
    writePalette("mono");
    expect(readPalette()).toBe("mono");
  });

  it("applies attributes to the root element", () => {
    applyLook({ palette: "mono", density: "compact", font: "system" });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("mono");
    expect(root.dataset.density).toBe("compact");
    expect(root.dataset.font).toBe("system");
  });
});
