import { describe, expect, it } from "vitest";
import {
  computeBrowserPlacement,
  isTrustedGeometry,
  placementFromGeometry,
} from "./apply-window";

const ultrawide = { availLeft: 0, availTop: 25, availWidth: 3440, availHeight: 1415 };

describe("computeBrowserPlacement", () => {
  it("puts the browser flush against the right edge of the app window", () => {
    const { rect, beside } = computeBrowserPlacement(
      { screenX: 100, screenY: 80, outerWidth: 1280, outerHeight: 840 },
      ultrawide,
    );
    expect(beside).toBe(true);
    expect(rect).toEqual({ x: 1380, y: 80, width: 1100, height: 840 });
  });

  it("uses the remaining width when it is below the cap", () => {
    const { rect, beside } = computeBrowserPlacement(
      { screenX: 0, screenY: 30, outerWidth: 1280, outerHeight: 800 },
      { availWidth: 2000, availHeight: 1200 },
    );
    expect(beside).toBe(true);
    expect(rect.x).toBe(1280);
    expect(rect.width).toBe(720);
  });

  it("falls back to the right half of the screen when there is no room", () => {
    const { rect, beside } = computeBrowserPlacement(
      { screenX: 0, screenY: 0, outerWidth: 1400, outerHeight: 900 },
      { availLeft: 0, availTop: 0, availWidth: 1512, availHeight: 900 },
    );
    expect(beside).toBe(false);
    expect(rect).toEqual({ x: 756, y: 0, width: 756, height: 900 });
  });

  it("keeps the browser inside the screen height and top edge", () => {
    const { rect } = computeBrowserPlacement(
      { screenX: 0, screenY: -50, outerWidth: 1000, outerHeight: 3000 },
      ultrawide,
    );
    expect(rect.y).toBe(25);
    expect(rect.height).toBe(1415);
  });

  it("assumes room when the app is on a display it can't measure", () => {
    const { rect, beside } = computeBrowserPlacement(
      { screenX: 5000, screenY: 0, outerWidth: 1200, outerHeight: 800 },
      { availLeft: 0, availTop: 0, availWidth: 1512, availHeight: 900 },
    );
    expect(beside).toBe(true);
    expect(rect.x).toBe(6200);
    expect(rect.width).toBe(900);
  });
});

describe("placementFromGeometry", () => {
  it("returns null for bogus webview geometry instead of a nonsense rectangle", () => {
    // e.g. a webview reporting 0 for outerWidth/outerHeight.
    const bogus = { screenX: 0, screenY: 1440, outerWidth: 0, outerHeight: 0 };
    expect(isTrustedGeometry(bogus, ultrawide)).toBe(false);
    expect(placementFromGeometry(bogus, ultrawide)).toBeNull();
    expect(
      placementFromGeometry(
        { screenX: NaN, screenY: 0, outerWidth: 1200, outerHeight: 800 },
        ultrawide,
      ),
    ).toBeNull();
    expect(
      placementFromGeometry(
        { screenX: 0, screenY: 0, outerWidth: 1200, outerHeight: 800 },
        { availWidth: 0, availHeight: 0 },
      ),
    ).toBeNull();
  });

  it("returns a placement for sane geometry", () => {
    const p = placementFromGeometry(
      { screenX: 0, screenY: 40, outerWidth: 1280, outerHeight: 840 },
      ultrawide,
    );
    expect(p?.beside).toBe(true);
    expect(p?.rect.x).toBe(1280);
  });
});
