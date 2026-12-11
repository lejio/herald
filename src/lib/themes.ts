/**
 * Density / font preferences. Light/dark/system mode lives in `theme.ts`.
 * The palette is locked to mono and applied as `data-theme` on <html>.
 */

export type PaletteId = "mono";

export type Density = "comfortable" | "compact";
export type FontId = "geist" | "jakarta" | "system";

export type PaletteInfo = {
  id: PaletteId;
  label: string;
  tagline: string;
  /** Preview swatches [surface, card, accent, text] per mode (hex-ish css). */
  preview: {
    light: [string, string, string, string];
    dark: [string, string, string, string];
  };
};

export const PALETTES: PaletteInfo[] = [
  {
    id: "mono",
    label: "Mono",
    tagline: "Pure grayscale, sharp corners",
    preview: {
      light: ["oklch(0.982 0 0)", "oklch(0.997 0 0)", "oklch(0.18 0 0)", "oklch(0.2 0 0)"],
      dark: ["oklch(0.165 0 0)", "oklch(0.205 0 0)", "oklch(0.94 0 0)", "oklch(0.96 0 0)"],
    },
  },
];

export const DENSITIES: { value: Density; label: string; hint: string }[] = [
  { value: "comfortable", label: "Comfortable", hint: "Roomier text and spacing" },
  { value: "compact", label: "Compact", hint: "Fit more on screen" },
];

export const FONTS: { value: FontId; label: string; sample: string }[] = [
  { value: "geist", label: "Geist", sample: "Clean and technical" },
  { value: "jakarta", label: "Jakarta", sample: "Friendly and rounded" },
  { value: "system", label: "System", sample: "Native to your OS" },
];

export const PALETTE_KEY = "px.palette";
export const DENSITY_KEY = "px.density";
export const FONT_KEY = "px.font";

export const DEFAULT_PALETTE: PaletteId = "mono";
export const DEFAULT_DENSITY: Density = "comfortable";
export const DEFAULT_FONT: FontId = "geist";

export function isPalette(v: unknown): v is PaletteId {
  return v === "mono";
}
export function isDensity(v: unknown): v is Density {
  return v === "comfortable" || v === "compact";
}
export function isFont(v: unknown): v is FontId {
  return v === "geist" || v === "jakarta" || v === "system";
}

function read<T extends string>(
  key: string,
  guard: (v: unknown) => v is T,
  fallback: T,
): T {
  try {
    const value = localStorage.getItem(key);
    if (guard(value)) return value;
  } catch {
    /* storage unavailable */
  }
  return fallback;
}

function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

/** Always mono; migrates any previously stored palette id. */
export const readPalette = (): PaletteId => {
  const stored = (() => {
    try {
      return localStorage.getItem(PALETTE_KEY);
    } catch {
      return null;
    }
  })();
  if (stored !== DEFAULT_PALETTE) writePalette(DEFAULT_PALETTE);
  return DEFAULT_PALETTE;
};
export const readDensity = () => read(DENSITY_KEY, isDensity, DEFAULT_DENSITY);
export const readFont = () => read(FONT_KEY, isFont, DEFAULT_FONT);
export const writePalette = (v: PaletteId) => write(PALETTE_KEY, v);
export const writeDensity = (v: Density) => write(DENSITY_KEY, v);
export const writeFont = (v: FontId) => write(FONT_KEY, v);

export type Look = { palette: PaletteId; density: Density; font: FontId };

export function applyLook(look: Look, root: HTMLElement = document.documentElement) {
  root.dataset.theme = DEFAULT_PALETTE;
  root.dataset.density = look.density;
  root.dataset.font = look.font;
}
