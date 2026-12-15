import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BRAND_MARK, LOGO_FONT_SIZE, brandMarkSrc } from "./brand";

describe("brand", () => {
  it("exposes light and dark mark paths", () => {
    expect(BRAND_MARK.light).toContain("light");
    expect(BRAND_MARK.dark).toContain("dark");
  });

  it("picks the mark from the resolved theme", () => {
    window.matchMedia = vi.fn().mockImplementation(
      (query: string) =>
        ({
          matches: query.includes("dark"),
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn(),
        }) as MediaQueryList,
    );
    expect(brandMarkSrc("light")).toBe(BRAND_MARK.light);
    expect(brandMarkSrc("dark")).toBe(BRAND_MARK.dark);
    expect(brandMarkSrc("system")).toBe(BRAND_MARK.dark);
  });

  it("keeps SVG wordmark font-size in sync with LOGO_FONT_SIZE", () => {
    for (const name of ["herald-mark-light.svg", "herald-mark-dark.svg"] as const) {
      const svg = readFileSync(resolve(process.cwd(), "public", name), "utf8");
      expect(svg).toContain(`font-size="${LOGO_FONT_SIZE}"`);
    }
  });
});
