export type ShortcutScope = "global" | "jobs" | "scan" | "portals";

export type ShortcutChord = {
  key: string;
  meta?: boolean;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
};

export type ShortcutDef = {
  id: string;
  label: string;
  group: string;
  keys: ShortcutChord[];
  scope?: ShortcutScope;
  /** Allow firing while focus is in an input/textarea/contenteditable */
  allowInInput?: boolean;
  when?: () => boolean;
  run: () => void;
};

export function formatChord(chord: ShortcutChord): string[] {
  const parts: string[] = [];
  const isMac =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/.test(navigator.platform);
  if (chord.meta) parts.push(isMac ? "⌘" : "Ctrl");
  if (chord.ctrl && !chord.meta) parts.push("Ctrl");
  if (chord.alt) parts.push(isMac ? "⌥" : "Alt");
  if (chord.shift) parts.push("⇧");
  const key = chord.key.length === 1 ? chord.key.toUpperCase() : chord.key;
  parts.push(key === " " ? "Space" : key === "Escape" ? "Esc" : key);
  return parts;
}

export function matchesChord(e: KeyboardEvent, chord: ShortcutChord): boolean {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const target = chord.key.length === 1 ? chord.key.toLowerCase() : chord.key;
  if (key !== target) return false;
  const wantMeta = Boolean(chord.meta);
  const wantCtrl = Boolean(chord.ctrl);
  const wantShift = Boolean(chord.shift);
  const wantAlt = Boolean(chord.alt);
  // On Mac, meta is ⌘; treat ctrl+key as alternate for meta chords.
  if (wantMeta) {
    if (!(e.metaKey || e.ctrlKey)) return false;
  } else if (wantCtrl) {
    if (!e.ctrlKey) return false;
  } else if (e.metaKey || e.ctrlKey) {
    return false;
  }
  // For symbols like "?", e.key already reflects Shift ("?" vs "/"), so a
  // strict shift check would make "?" lose to the bare "/" shortcut.
  const isLetter = chord.key.length === 1 && /[a-z]/i.test(chord.key);
  if (isLetter || chord.key.length > 1) {
    if (e.shiftKey !== wantShift) return false;
  }
  if (e.altKey !== wantAlt) return false;
  return true;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return Boolean(target.closest("[contenteditable='true'], input, textarea, select"));
}
