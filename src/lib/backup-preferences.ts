import { DENSITY_KEY, FONT_KEY, PALETTE_KEY } from "@/lib/themes";
import { THEME_STORAGE_KEY } from "@/lib/theme";

const KEYS = [
  THEME_STORAGE_KEY, PALETTE_KEY, DENSITY_KEY, FONT_KEY, "px.tours", "px.scanType",
  "px.jobsDetailWidth", "px.applyRailRatio", "px.applyRailWidth", "px.applyRailCollapsed",
  "px.applyRailTab", "px.applyVisibleBrowser",
];

export function readBackupPreferences(): Record<string, string> {
  const preferences: Record<string, string> = {};
  try {
    for (const key of KEYS) {
      const value = localStorage.getItem(key);
      if (value !== null) preferences[key] = value;
    }
  } catch {
    // Local preferences can be unavailable in browser privacy modes.
  }
  return preferences;
}

export function restoreBackupPreferences(preferences: Record<string, string>) {
  try {
    for (const key of KEYS) {
      const value = preferences[key];
      if (typeof value === "string") localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    }
  } catch {
    // The bridge has already restored the job-search data.
  }
}
