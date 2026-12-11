import { useEffect, useRef } from "react";
import {
  isEditableTarget,
  matchesChord,
  type ShortcutDef,
} from "@/lib/shortcuts";

export function useShortcuts(shortcuts: ShortcutDef[]) {
  const ref = useRef(shortcuts);
  ref.current = shortcuts;

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      const list = ref.current;
      for (const shortcut of list) {
        if (shortcut.when && !shortcut.when()) continue;
        if (!shortcut.keys.some((chord) => matchesChord(e, chord))) continue;
        if (isEditableTarget(e.target) && !shortcut.allowInInput) continue;
        e.preventDefault();
        e.stopPropagation();
        shortcut.run();
        return;
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
