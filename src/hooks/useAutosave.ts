import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "error";

/**
 * Debounced autosave. `schedule(value)` queues a save; the latest value always
 * wins, and a pending value is flushed when the component unmounts.
 */
export function useAutosave<T>(save: (value: T) => Promise<void>, delay = 700) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<{ value: T } | null>(null);
  const timer = useRef<number | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;
  const mounted = useRef(true);

  const flush = useCallback(async () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    for (;;) {
      if (inFlight.current) {
        await inFlight.current;
        continue;
      }
      if (!pending.current) return;
      const { value } = pending.current;
      pending.current = null;
      if (mounted.current) setStatus("saving");
      const task = Promise.resolve().then(() => saveRef.current(value));
      inFlight.current = task;
      try {
        await task;
        if (mounted.current) {
          setError(null);
          setStatus(pending.current ? "dirty" : "saved");
        }
      } catch (e) {
        if (mounted.current) {
          setError(e instanceof Error ? e.message : String(e));
          setStatus("error");
        }
        throw e;
      } finally {
        if (inFlight.current === task) inFlight.current = null;
      }
    }
  }, []);

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value };
      setStatus("dirty");
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush().catch(() => {}), delay);
    },
    [delay, flush],
  );

  /** Drop a queued save (used when fresher data arrives from elsewhere). */
  const cancel = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    pending.current = null;
    if (mounted.current && !inFlight.current) setStatus("idle");
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) window.clearTimeout(timer.current);
      // Don't lose edits made right before navigating away.
      if (pending.current) {
        const { value } = pending.current;
        pending.current = null;
        void saveRef.current(value).catch(() => {});
      }
    };
  }, []);

  return { status, error, schedule, flush, cancel };
}
