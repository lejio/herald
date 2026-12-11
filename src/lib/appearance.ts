import { useSyncExternalStore } from "react";
import {
  applyTheme,
  readStoredTheme,
  writeStoredTheme,
  type Theme,
} from "./theme";
import {
  applyLook,
  readDensity,
  readFont,
  readPalette,
  writeDensity,
  writeFont,
  writePalette,
  type Density,
  type FontId,
  type PaletteId,
} from "./themes";

export type Appearance = {
  mode: Theme;
  palette: PaletteId;
  density: Density;
  font: FontId;
};

let state: Appearance | null = null;
const listeners = new Set<() => void>();

function load(): Appearance {
  if (!state) {
    state = {
      mode: readStoredTheme(),
      palette: readPalette(),
      density: readDensity(),
      font: readFont(),
    };
  }
  return state;
}

function commit(next: Appearance) {
  state = next;
  applyTheme(next.mode);
  applyLook(next);
  listeners.forEach((l) => l());
}

export function setAppearance(patch: Partial<Appearance>) {
  const cur = load();
  const next = { ...cur, ...patch };
  if (patch.mode) writeStoredTheme(next.mode);
  if (patch.palette) writePalette(next.palette);
  if (patch.density) writeDensity(next.density);
  if (patch.font) writeFont(next.font);
  commit(next);
}

/** Apply the persisted appearance at startup (also keeps `system` in sync). */
export function initAppearance() {
  commit(load());
  if (typeof window !== "undefined" && window.matchMedia) {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    media.addEventListener?.("change", () => {
      if (load().mode === "system") applyTheme("system");
    });
  }
}

export function getAppearance() {
  return load();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useAppearance() {
  const value = useSyncExternalStore(subscribe, load, load);
  return {
    ...value,
    setMode: (mode: Theme) => setAppearance({ mode }),
    setPalette: (palette: PaletteId) => setAppearance({ palette }),
    setDensity: (density: Density) => setAppearance({ density }),
    setFont: (font: FontId) => setAppearance({ font }),
  };
}
