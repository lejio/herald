import { useEffect, useRef } from "react";

/**
 * Lightweight "this data changed elsewhere" signal. The assistant (or anything
 * else that saves behind a page's back) emits it; pages showing that data
 * reload so they never go stale.
 */
export type DataKind = "profile" | "preferences" | "memory";

const EVENT = "px:data-changed";

export function emitDataChanged(kind: DataKind) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { kind } }));
}

/** Run `onChange` whenever `kind` is reported changed. */
export function useDataChanged(kind: DataKind, onChange: () => void) {
  const ref = useRef(onChange);
  ref.current = onChange;
  useEffect(() => {
    const handler = (e: Event) => {
      if ((e as CustomEvent<{ kind: DataKind }>).detail?.kind === kind) ref.current();
    };
    window.addEventListener(EVENT, handler);
    return () => window.removeEventListener(EVENT, handler);
  }, [kind]);
}
