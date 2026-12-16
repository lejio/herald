import { useCallback, useEffect, useRef, useState } from "react";

/** Default inactivity before the home cover appears. */
export const IDLE_MS = 120_000;

const ACTIVITY_EVENTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "touchstart",
  "wheel",
] as const;

type Options = {
  /** When false, the timer is cleared and the cover cannot appear from idle. */
  enabled: boolean;
  /** Temporarily stop arming (e.g. command palette or help open). */
  paused?: boolean;
};

/**
 * Shows a cover after a stretch of inactivity. While the cover is visible the
 * idle timer stays off; the caller dismisses on interaction.
 */
export function useIdleCover({ enabled, paused = false }: Options) {
  const [visible, setVisible] = useState(false);
  const timerRef = useRef<number | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  const clear = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const arm = useCallback(() => {
    clear();
    if (!enabled || paused || visibleRef.current) return;
    timerRef.current = window.setTimeout(() => {
      setVisible(true);
    }, IDLE_MS);
  }, [clear, enabled, paused]);

  const dismiss = useCallback(() => {
    setVisible(false);
  }, []);

  const show = useCallback(() => {
    clear();
    setVisible(true);
  }, [clear]);

  useEffect(() => {
    if (!enabled && visible) setVisible(false);
  }, [enabled, visible]);

  useEffect(() => {
    if (!enabled || paused || visible) {
      clear();
      return;
    }

    arm();
    const onActivity = () => arm();
    for (const event of ACTIVITY_EVENTS) {
      window.addEventListener(event, onActivity, { passive: true });
    }
    return () => {
      clear();
      for (const event of ACTIVITY_EVENTS) {
        window.removeEventListener(event, onActivity);
      }
    };
  }, [enabled, paused, visible, arm, clear]);

  return { visible, dismiss, show };
}
