import { useEffect, useMemo, useRef } from "react";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { ShortcutDef } from "@/lib/shortcuts";
import type { AppRoute } from "@/lib/routing";

export const NAV_TARGETS = {
  pipeline: { section: "pipeline", status: "inbox" },
  discover: { section: "discover", sub: "scans" },
  sources: { section: "sources", kind: "companies" },
  preferences: { section: "discover", sub: "preferences" },
  cvs: { section: "cvs" },
  profile: { section: "profile" },
  settings: { section: "settings", part: "general" },
} as const satisfies Record<string, AppRoute>;

export type NavTarget = keyof typeof NAV_TARGETS;

type Handlers = {
  route: AppRoute;
  go: (route: AppRoute) => void;
  openPalette: () => void;
  openHelp: () => void;
  refresh: () => void;
  cycleMode: () => void;
  focusSearch: () => void;
  startScan: () => void;
  toggleAssistant?: () => void;
};

/** Global shortcuts: Cmd-1..6, Cmd-,, g-then-key, palette, help. */
export function useAppShortcuts(h: Handlers) {
  const ref = useRef(h);
  ref.current = h;
  const goChord = useRef(false);
  const goTimer = useRef<number | null>(null);

  const shortcuts: ShortcutDef[] = useMemo(() => {
    const nav = (
      label: string,
      id: string,
      keys: ShortcutDef["keys"],
      target: NavTarget,
    ): ShortcutDef => ({
      id,
      label,
      group: "Navigate",
      keys,
      run: () => ref.current.go(NAV_TARGETS[target]),
    });
    return [
      {
        id: "palette",
        label: "Open command palette",
        group: "General",
        keys: [{ key: "k", meta: true }],
        allowInInput: true,
        run: () => ref.current.openPalette(),
      },
      {
        id: "assistant",
        label: "Ask the assistant",
        group: "General",
        keys: [{ key: "j", meta: true }],
        allowInInput: true,
        run: () => ref.current.toggleAssistant?.(),
      },
      {
        id: "help",
        label: "Keyboard shortcuts",
        group: "General",
        keys: [{ key: "?" }],
        run: () => ref.current.openHelp(),
      },
      {
        id: "refresh",
        label: "Refresh current view",
        group: "General",
        keys: [{ key: "r", meta: true }],
        run: () => ref.current.refresh(),
      },
      {
        id: "theme",
        label: "Toggle light / dark",
        group: "General",
        keys: [{ key: "t", meta: true, shift: true }],
        run: () => ref.current.cycleMode(),
      },
      {
        id: "focus-search",
        label: "Focus search",
        group: "General",
        keys: [{ key: "/" }],
        run: () => ref.current.focusSearch(),
      },
      {
        id: "start-scan",
        label: "Start scan…",
        group: "Actions",
        keys: [{ key: "n" }],
        when: () => {
          const r = ref.current.route;
          return r.section === "discover" && r.sub === "scans";
        },
        run: () => ref.current.startScan(),
      },
      nav("Go to Pipeline", "nav-pipeline", [{ key: "1", meta: true }], "pipeline"),
      nav("Go to Discover", "nav-discover", [{ key: "2", meta: true }], "discover"),
      nav("Go to Sources", "nav-sources", [{ key: "3", meta: true }], "sources"),
      nav("Go to Job preferences", "nav-preferences", [{ key: "4", meta: true }], "preferences"),
      nav("Go to Profile", "nav-profile", [{ key: "5", meta: true }], "profile"),
      nav("Go to CVs", "nav-cvs", [{ key: "6", meta: true }], "cvs"),
      nav("Go to Settings", "nav-settings", [{ key: ",", meta: true }], "settings"),
    ];
  }, []);

  // g-then-key navigation (Linear-style).
  useEffect(() => {
    const map: Record<string, NavTarget> = {
      j: "pipeline",
      p: "pipeline",
      d: "discover",
      s: "sources",
      f: "preferences",
      u: "profile",
      c: "cvs",
      ",": "settings",
    };
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (goChord.current) {
        goChord.current = false;
        if (goTimer.current) window.clearTimeout(goTimer.current);
        const target = map[e.key.toLowerCase()];
        if (target) {
          e.preventDefault();
          ref.current.go(NAV_TARGETS[target]);
        }
        return;
      }
      if (e.key.toLowerCase() === "g" && !e.shiftKey) {
        goChord.current = true;
        goTimer.current = window.setTimeout(() => {
          goChord.current = false;
        }, 800);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (goTimer.current) window.clearTimeout(goTimer.current);
    };
  }, []);

  useShortcuts(shortcuts);
  return shortcuts;
}
