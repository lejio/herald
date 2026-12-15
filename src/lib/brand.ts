import { resolvedTheme, type Theme } from "./theme";

/** Wordmark font size in the square herald-mark SVGs (viewBox 1024). */
export const LOGO_FONT_SIZE = 280;

/** Default display size for BrandMark in onboarding. */
export const ONBOARDING_BRAND_SIZE = 64;

export const BRAND_MARK = {
  light: "/herald-mark-light.svg",
  dark: "/herald-mark-dark.svg",
} as const;

/** Pick the light or dark mark for the resolved appearance. */
export function brandMarkSrc(mode: Theme): string {
  return BRAND_MARK[resolvedTheme(mode)];
}
