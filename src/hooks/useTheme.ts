import { useAppearance } from "@/lib/appearance";

/** Light / dark / system mode (palette, density and font: `useAppearance`). */
export function useTheme() {
  const { mode, setMode } = useAppearance();
  return { theme: mode, setTheme: setMode };
}
