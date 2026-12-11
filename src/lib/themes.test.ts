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
    expect(isPalette("neon")).toBe(false);
    expect(isDensity("compact")).toBe(true);
    expect(isDensity("huge")).toBe(false);
    expect(isFont("jakarta")).toBe(true);
    expect(isFont("comic")).toBe(false);
  });

  it("falls back to defaults and round-trips the palette", () => {
    expect(readPalette()).toBe(DEFAULT_PALETTE);
    expect(readDensity()).toBe(DEFAULT_DENSITY);
    expect(readFont()).toBe(DEFAULT_FONT);
    writePalette("forest");
    expect(readPalette()).toBe("forest");
  });

  it("applies attributes to the root element", () => {
    applyLook({ palette: "paper", density: "compact", font: "system" });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("paper");
    expect(root.dataset.density).toBe("compact");
    expect(root.dataset.font).toBe("system");
  });
});
