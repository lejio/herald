import type { ApplyWindowRect } from "../api";

export type AppWindowInfo = {
  screenX: number;
  screenY: number;
  outerWidth: number;
  outerHeight: number;
};

export type ScreenInfo = {
  /** Not available in every webview; defaults to 0. */
  availLeft?: number;
  availTop?: number;
  availWidth: number;
  availHeight: number;
};

/** Narrowest browser window worth opening beside the app. */
export const MIN_BESIDE_WIDTH = 520;
export const MAX_BROWSER_WIDTH = 1100;
/** Used when the app sits on a display we can't measure. */
const UNKNOWN_SCREEN_WIDTH = 900;

/**
 * Pick a screen rectangle for the browser window so it sits right beside the
 * Project X window. When there isn't room beside the app, fall back to the
 * right half of the screen (`beside: false`) so the UI can tell the user to
 * make room.
 */
export function computeBrowserPlacement(
  win: AppWindowInfo,
  screen: ScreenInfo,
): { rect: ApplyWindowRect; beside: boolean } {
  const regionLeft = screen.availLeft ?? 0;
  const regionTop = screen.availTop ?? 0;
  const regionRight = regionLeft + screen.availWidth;
  const appRight = win.screenX + win.outerWidth;
  const appCenter = win.screenX + win.outerWidth / 2;
  const top = Math.max(win.screenY, regionTop);
  const height = Math.max(400, Math.min(win.outerHeight, screen.availHeight));

  const onThisRegion = appCenter >= regionLeft && appCenter < regionRight;
  // Unknown display geometry: assume there is room and let the OS clamp it.
  const room = onThisRegion ? regionRight - appRight : UNKNOWN_SCREEN_WIDTH;

  if (room >= MIN_BESIDE_WIDTH) {
    return {
      rect: {
        x: Math.round(appRight),
        y: Math.round(top),
        width: Math.round(Math.min(room, MAX_BROWSER_WIDTH)),
        height: Math.round(height),
      },
      beside: true,
    };
  }
  return {
    rect: {
      x: Math.round(regionLeft + screen.availWidth / 2),
      y: Math.round(regionTop),
      width: Math.round(screen.availWidth / 2),
      height: Math.round(screen.availHeight),
    },
    beside: false,
  };
}

export type Placement = { rect: ApplyWindowRect; beside: boolean };

/** Smallest app window we trust; anything below means the geometry is bogus. */
const MIN_TRUSTED_APP_SIZE = 300;

/**
 * True when the measurements look real. Some webviews report 0 or a tiny
 * `outerWidth/outerHeight`, which would produce a nonsense window rectangle.
 */
export function isTrustedGeometry(win: AppWindowInfo, screen: ScreenInfo): boolean {
  const nums = [
    win.screenX,
    win.screenY,
    win.outerWidth,
    win.outerHeight,
    screen.availWidth,
    screen.availHeight,
  ];
  return (
    nums.every((n) => Number.isFinite(n)) &&
    win.outerWidth >= MIN_TRUSTED_APP_SIZE &&
    win.outerHeight >= MIN_TRUSTED_APP_SIZE &&
    screen.availWidth >= MIN_TRUSTED_APP_SIZE &&
    screen.availHeight >= MIN_TRUSTED_APP_SIZE
  );
}

/** Placement from measured geometry, or null when it can't be trusted. */
export function placementFromGeometry(
  win: AppWindowInfo,
  screen: ScreenInfo,
): Placement | null {
  return isTrustedGeometry(win, screen) ? computeBrowserPlacement(win, screen) : null;
}

/** Geometry from the standard browser/webview globals (CSS pixels). */
function readWebGeometry(): { win: AppWindowInfo; screen: ScreenInfo } {
  const s = window.screen as Screen & { availLeft?: number; availTop?: number };
  return {
    win: {
      screenX: window.screenX,
      screenY: window.screenY,
      outerWidth: window.outerWidth,
      outerHeight: window.outerHeight,
    },
    screen: {
      availLeft: s.availLeft,
      availTop: s.availTop,
      availWidth: s.availWidth,
      availHeight: s.availHeight,
    },
  };
}

/**
 * Geometry from Tauri's native window API, in logical points (what Chrome's
 * `--window-position` expects). Webview globals are unreliable inside Tauri,
 * so this is preferred there.
 */
async function readTauriGeometry(): Promise<{ win: AppWindowInfo; screen: ScreenInfo } | null> {
  if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return null;
  try {
    const { getCurrentWindow, currentMonitor } = await import("@tauri-apps/api/window");
    const w = getCurrentWindow();
    const [pos, size, scale, mon] = await Promise.all([
      w.outerPosition(),
      w.outerSize(),
      w.scaleFactor(),
      currentMonitor(),
    ]);
    if (!mon || !scale) return null;
    const ms = mon.scaleFactor || scale;
    const area = mon.workArea ?? { position: mon.position, size: mon.size };
    return {
      win: {
        screenX: pos.x / scale,
        screenY: pos.y / scale,
        outerWidth: size.width / scale,
        outerHeight: size.height / scale,
      },
      screen: {
        availLeft: area.position.x / ms,
        availTop: area.position.y / ms,
        availWidth: area.size.width / ms,
        availHeight: area.size.height / ms,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Where to open the browser window. Returns null when the window geometry
 * can't be measured reliably — the browser then opens wherever it last was
 * and the user can drag it beside the app.
 */
export async function currentPlacement(): Promise<Placement | null> {
  const tauri = await readTauriGeometry();
  if (tauri) {
    const p = placementFromGeometry(tauri.win, tauri.screen);
    if (p) return p;
  }
  const web = readWebGeometry();
  return placementFromGeometry(web.win, web.screen);
}
