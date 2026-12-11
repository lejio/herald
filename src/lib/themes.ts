/**
 * Palette / density / font preferences. These sit next to the light/dark/system
 * mode in `theme.ts`. Everything is applied as attributes on <html>, and the
 * actual colors live in `index.css` (`[data-theme="…"]`).
 */

export type PaletteId =
  | "aurora"
  | "paper"
  | "midnight"
  | "forest"
  | "sunset"
  | "mono";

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
    id: "aurora",
    label: "Aurora",
    tagline: "Soft violet, glassy and calm",
    preview: {
      light: ["oklch(0.982 0.014 280)", "oklch(0.997 0.005 280)", "oklch(0.55 0.2 285)", "oklch(0.2 0.02 280)"],
      dark: ["oklch(0.165 0.014 280)", "oklch(0.205 0.015 280)", "oklch(0.72 0.2 285)", "oklch(0.96 0.007 280)"],
    },
  },
  {
    id: "paper",
    label: "Paper",
    tagline: "Warm editorial, easy on the eyes",
    preview: {
      light: ["oklch(0.982 0.012 85)", "oklch(0.997 0.005 85)", "oklch(0.55 0.15 45)", "oklch(0.2 0.018 85)"],
      dark: ["oklch(0.165 0.012 85)", "oklch(0.205 0.013 85)", "oklch(0.72 0.15 45)", "oklch(0.96 0.006 85)"],
    },
  },
  {
    id: "midnight",
    label: "Midnight",
    tagline: "Deep blue with crisp contrast",
    preview: {
      light: ["oklch(0.982 0.02 255)", "oklch(0.997 0.008 255)", "oklch(0.55 0.16 235)", "oklch(0.2 0.03 255)"],
      dark: ["oklch(0.165 0.02 255)", "oklch(0.205 0.022 255)", "oklch(0.72 0.16 235)", "oklch(0.96 0.01 255)"],
    },
  },
  {
    id: "forest",
    label: "Forest",
    tagline: "Muted greens, grounded and focused",
    preview: {
      light: ["oklch(0.982 0.012 160)", "oklch(0.997 0.005 160)", "oklch(0.55 0.13 160)", "oklch(0.2 0.018 160)"],
      dark: ["oklch(0.165 0.012 160)", "oklch(0.205 0.013 160)", "oklch(0.72 0.13 160)", "oklch(0.96 0.006 160)"],
    },
  },
  {
    id: "sunset",
    label: "Sunset",
    tagline: "Warm coral, rounded and friendly",
    preview: {
      light: ["oklch(0.982 0.014 40)", "oklch(0.997 0.006 40)", "oklch(0.55 0.19 25)", "oklch(0.2 0.02 40)"],
      dark: ["oklch(0.165 0.014 40)", "oklch(0.205 0.015 40)", "oklch(0.72 0.19 25)", "oklch(0.96 0.007 40)"],
    },
  },
  {
    id: "mono",
    label: "Mono",
    tagline: "Pure grayscale, sharp corners",
    preview: {
      light: ["oklch(0.982 0 0)", "oklch(0.997 0 0)", "oklch(0.25 0 0)", "oklch(0.2 0 0)"],
      dark: ["oklch(0.165 0 0)", "oklch(0.205 0 0)", "oklch(0.85 0 0)", "oklch(0.96 0 0)"],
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

export const DEFAULT_PALETTE: PaletteId = "aurora";
export const DEFAULT_DENSITY: Density = "comfortable";
export const DEFAULT_FONT: FontId = "geist";

export function isPalette(v: unknown): v is PaletteId {
  return PALETTES.some((p) => p.id === v);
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

export const readPalette = () => read(PALETTE_KEY, isPalette, DEFAULT_PALETTE);
export const readDensity = () => read(DENSITY_KEY, isDensity, DEFAULT_DENSITY);
export const readFont = () => read(FONT_KEY, isFont, DEFAULT_FONT);
export const writePalette = (v: PaletteId) => write(PALETTE_KEY, v);
export const writeDensity = (v: Density) => write(DENSITY_KEY, v);
export const writeFont = (v: FontId) => write(FONT_KEY, v);

export type Look = { palette: PaletteId; density: Density; font: FontId };

export function applyLook(look: Look, root: HTMLElement = document.documentElement) {
  root.dataset.theme = look.palette;
  root.dataset.density = look.density;
  root.dataset.font = look.font;
}
