import { useEffect, type RefObject } from "react";
import type { NativeBounds } from "@/lib/native-apply";

type ViewHost = {
  setBounds?: (bounds: NativeBounds) => Promise<unknown>;
  setVisible?: (visible: boolean) => Promise<unknown>;
};

/** Overlays that must paint above the page; a native webview can't sit under them. */
export const OVERLAY_SELECTOR = [
  '[data-slot="dialog-overlay"]',
  '[data-slot="dropdown-menu-content"]',
  '[data-slot="dropdown-menu-sub-content"]',
  '[data-slot="popover-content"]',
  '[data-slot="select-content"]',
  // Guided tours dim the page; the page itself can't be seen through them.
  ".driver-popover",
].join(",");

const MIN_SIZE = 8;
const OVERLAY_CHECK_MS = 150;

export function boundsFromRect(r: {
  left: number;
  top: number;
  width: number;
  height: number;
}): NativeBounds {
  return {
    x: Math.round(r.left),
    y: Math.round(r.top),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}

/**
 * Keep a native child webview glued to a placeholder element: follows its
 * position/size every frame (only calling the host when it changed) and hides
 * the webview while an overlay is open or the placeholder isn't visible.
 */
export function useEmbeddedView(
  ref: RefObject<HTMLElement | null>,
  host: ViewHost | null,
  active: boolean,
) {
  useEffect(() => {
    if (!active || !host?.setBounds) return;
    let raf = 0;
    let stopped = false;
    let sentKey = "";
    let inFlight = false;
    let pending: NativeBounds | null = null;
    let shown: boolean | null = null;
    let overlay = false;
    let lastOverlayCheck = -Infinity;

    const flush = (b: NativeBounds) => {
      const key = `${b.x},${b.y},${b.width},${b.height}`;
      if (key === sentKey) {
        if (shown !== true) {
          shown = true;
          void host.setVisible?.(true)?.catch(() => {});
        }
        return Promise.resolve();
      }
      if (inFlight) {
        pending = b;
        return Promise.resolve();
      }
      inFlight = true;
      return host
        .setBounds?.(b)
        .then(() => {
          sentKey = key;
          // The native view starts at its creation bounds. Do not show it
          // until the first bounds update succeeds, or it can briefly cover
          // the header before the layout has settled.
          if (!stopped && shown !== true) {
            shown = true;
            void host.setVisible?.(true)?.catch(() => {});
          }
        })
        .catch(() => {
          /* webview not open yet — retry next frame */
        })
        .finally(() => {
          inFlight = false;
          if (pending) {
            const next = pending;
            pending = null;
            flush(next);
          }
        });
    };

    const tick = (now: number) => {
      if (stopped) return;
      const el = ref.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (now - lastOverlayCheck >= OVERLAY_CHECK_MS) {
          lastOverlayCheck = now;
          overlay = document.querySelector(OVERLAY_SELECTOR) != null;
        }
        const visible = rect.width > MIN_SIZE && rect.height > MIN_SIZE && !overlay;

        if (visible) flush(boundsFromRect(rect));
        if (!visible && visible !== shown) {
          shown = visible;
          void host.setVisible?.(visible)?.catch(() => {});
        }
      }
      raf = requestAnimationFrame(tick);
    };

    const observer =
      ref.current && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            sentKey = "";
          })
        : null;
    observer?.observe(ref.current!);
    const onResize = () => {
      sentKey = "";
    };
    window.addEventListener("resize", onResize);
    raf = requestAnimationFrame(tick);
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener("resize", onResize);
    };
  }, [ref, host, active]);
}
