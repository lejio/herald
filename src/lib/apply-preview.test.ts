import { describe, expect, it } from "vitest";
import { mapPreviewClick } from "./apply-preview";

describe("mapPreviewClick", () => {
  it("scales preview coordinates to the page viewport", () => {
    const rect = { left: 10, top: 20, width: 640, height: 360 };
    expect(mapPreviewClick({ clientX: 330, clientY: 200 }, rect, { w: 1280, h: 720 })).toEqual({
      x: 640,
      y: 360,
    });
  });

  it("ignores clicks outside the image", () => {
    const rect = { left: 0, top: 0, width: 100, height: 50 };
    expect(mapPreviewClick({ clientX: 200, clientY: 10 }, rect, { w: 1280, h: 720 })).toBeNull();
    expect(mapPreviewClick({ clientX: 5, clientY: 5 }, { ...rect, width: 0 }, { w: 1, h: 1 })).toBeNull();
  });
});
