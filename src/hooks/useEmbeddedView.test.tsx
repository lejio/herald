import { render } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { boundsFromRect, useEmbeddedView } from "./useEmbeddedView";

let rafQueue: FrameRequestCallback[] = [];
let clock = 0;

/** Run one animation frame, `advance` ms after the previous one. */
async function frame(advance = 16) {
  clock += advance;
  const cbs = rafQueue;
  rafQueue = [];
  cbs.forEach((cb) => cb(clock));
  // let setBounds().then(...) settle
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  rafQueue = [];
  clock = 1000;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    rafQueue = [];
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

function Harness({
  host,
  rect,
}: {
  host: Parameters<typeof useEmbeddedView>[1];
  rect: { left: number; top: number; width: number; height: number };
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEmbeddedView(ref, host, true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.getBoundingClientRect = () =>
      ({ ...rect, right: 0, bottom: 0, x: 0, y: 0, toJSON() {} }) as DOMRect;
  }, [rect]);
  return <div ref={ref} />;
}

describe("boundsFromRect", () => {
  it("rounds to whole logical pixels", () => {
    expect(boundsFromRect({ left: 10.4, top: 20.6, width: 300.5, height: 200.2 })).toEqual({
      x: 10,
      y: 21,
      width: 301,
      height: 200,
    });
  });
});

describe("useEmbeddedView", () => {
  it("sends bounds once and again only when they change", async () => {
    const setBounds = vi.fn().mockResolvedValue(undefined);
    const setVisible = vi.fn().mockResolvedValue(undefined);
    const rect = { left: 10, top: 20, width: 300, height: 200 };
    const { rerender } = render(<Harness host={{ setBounds, setVisible }} rect={rect} />);

    await frame();
    await frame();
    await frame();
    expect(setBounds).toHaveBeenCalledTimes(1);
    expect(setBounds).toHaveBeenCalledWith({ x: 10, y: 20, width: 300, height: 200 });

    rerender(<Harness host={{ setBounds, setVisible }} rect={{ ...rect, width: 420 }} />);
    await frame();
    await frame();
    expect(setBounds).toHaveBeenLastCalledWith({ x: 10, y: 20, width: 420, height: 200 });
  });

  it("hides the webview under an overlay and shows it again afterwards", async () => {
    const setBounds = vi.fn().mockResolvedValue(undefined);
    const setVisible = vi.fn().mockResolvedValue(undefined);
    render(<Harness host={{ setBounds, setVisible }} rect={{ left: 0, top: 0, width: 300, height: 200 }} />);

    await frame();
    expect(setVisible).toHaveBeenLastCalledWith(true);

    const overlay = document.createElement("div");
    overlay.setAttribute("data-slot", "dialog-overlay");
    document.body.appendChild(overlay);
    await frame(200);
    expect(setVisible).toHaveBeenLastCalledWith(false);

    overlay.remove();
    await frame(200);
    expect(setVisible).toHaveBeenLastCalledWith(true);
  });

  it("hides a collapsed placeholder", async () => {
    const setBounds = vi.fn().mockResolvedValue(undefined);
    const setVisible = vi.fn().mockResolvedValue(undefined);
    render(<Harness host={{ setBounds, setVisible }} rect={{ left: 0, top: 0, width: 0, height: 0 }} />);
    await frame();
    expect(setVisible).toHaveBeenLastCalledWith(false);
    expect(setBounds).not.toHaveBeenCalled();
  });

  it("retries bounds until the webview exists", async () => {
    const setBounds = vi
      .fn()
      .mockRejectedValueOnce(new Error("No apply webview"))
      .mockResolvedValue(undefined);
    render(
      <Harness
        host={{ setBounds, setVisible: vi.fn().mockResolvedValue(undefined) }}
        rect={{ left: 0, top: 0, width: 300, height: 200 }}
      />,
    );
    await frame();
    await frame();
    await frame();
    expect(setBounds.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("flushes the latest bounds after an in-flight resize", async () => {
    let resolveFirst!: () => void;
    const setBounds = vi.fn().mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          // First call hangs until the test releases it; later calls resolve on the next macrotask.
          if (setBounds.mock.calls.length === 1) {
            resolveFirst = resolve;
            return;
          }
          queueMicrotask(resolve);
        }),
    );
    const host = { setBounds, setVisible: vi.fn().mockResolvedValue(undefined) };
    const { rerender } = render(
      <Harness host={host} rect={{ left: 0, top: 0, width: 300, height: 200 }} />,
    );

    await frame();
    expect(setBounds).toHaveBeenCalledTimes(1);
    expect(setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 300, height: 200 });

    rerender(<Harness host={host} rect={{ left: 0, top: 0, width: 400, height: 200 }} />);
    await frame();
    rerender(<Harness host={host} rect={{ left: 0, top: 0, width: 500, height: 220 }} />);
    await frame();
    expect(setBounds).toHaveBeenCalledTimes(1);

    resolveFirst();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(setBounds.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(setBounds).toHaveBeenLastCalledWith({ x: 0, y: 0, width: 500, height: 220 });
  });
});
