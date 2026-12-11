import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { ApplyField, ApplySession, InboxJob } from "@/api";
import { boundsFromRect, useEmbeddedView } from "@/hooks/useEmbeddedView";
import { createApplyDriver, type ApplyDriver } from "@/lib/apply-driver";
import { currentPlacement } from "@/lib/apply-window";
import type { ApplyBridge } from "@/lib/assistant-tools";
import { fieldStableKey, isResumeLabel } from "../../../shared/apply-core.mjs";

const VISIBLE_PREF_KEY = "px.applyVisibleBrowser";

/** Show the real browser window by default; remember the user's choice. */
function readVisiblePref(): boolean {
  try {
    return localStorage.getItem(VISIBLE_PREF_KEY) !== "0";
  } catch {
    return true;
  }
}

export function writeVisiblePref(visible: boolean) {
  try {
    localStorage.setItem(VISIBLE_PREF_KEY, visible ? "1" : "0");
  } catch {
    /* storage unavailable */
  }
}

export function hasValue(f: ApplyField): boolean {
  return f.kind === "checkbox" ? f.value === true : String(f.value ?? "").trim() !== "";
}

export function isNavigable(f: ApplyField): boolean {
  return !f.unsupported;
}

export type Placement = "hidden" | "beside" | "half" | "unknown";

/**
 * Owns one apply session: opens the application (embedded webview, real
 * browser window or hidden Obscura), keeps it in sync, and exposes the
 * actions the rail needs. Always closes the session on unmount.
 */
export function useApplySession(
  job: InboxJob,
  placeholderRef: RefObject<HTMLElement | null>,
  driverOverride?: ApplyDriver,
) {
  const driver = useMemo(() => driverOverride ?? createApplyDriver(), [driverOverride]);
  const embedded = driver.embedded;

  const [session, setSession] = useState<ApplySession | null>(null);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [frame, setFrame] = useState<{ src: string } | null>(null);
  const [visible, setVisibleState] = useState(readVisiblePref);
  const [placement, setPlacement] = useState<Placement>("beside");
  const sidRef = useRef<string | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const jobId = job.id ?? null;
  const jobUrl = job.url;

  /** Serialize mutating calls so blur-commit then focus/next stay in order. */
  const run = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.current.then(fn);
    chain.current = p.catch(() => {});
    return p;
  }, []);

  const fail = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  useEffect(() => {
    if (jobId == null) {
      setStarting(false);
      setError("This job can't be applied to from here (no id).");
      return;
    }
    let cancelled = false;
    const ctrl = new AbortController();
    setSession(null);
    setFrame(null);
    setDrafts({});
    setError(null);
    setInfo(null);
    setStarting(true);
    const timer = window.setTimeout(() => {
      void (async () => {
        const place = !embedded && visible ? await currentPlacement() : null;
        if (cancelled) return null;
        setPlacement(!visible ? "hidden" : place ? (place.beside ? "beside" : "half") : "unknown");
        const bounds =
          embedded && placeholderRef.current
            ? boundsFromRect(placeholderRef.current.getBoundingClientRect())
            : null;
        return driver.start(
          { id: jobId, url: jobUrl },
          { visible, placement: place?.rect ?? null, bounds },
        );
      })()
        .then((res) => {
          if (!res) return;
          const s = res.session;
          if (cancelled) {
            void driver.close(s.id).catch(() => {});
            return;
          }
          sidRef.current = s.id;
          setSession(s);
          const first =
            s.fields.find((f) => f.required && !hasValue(f) && isNavigable(f)) ??
            s.fields.find(isNavigable);
          setCurrent(first ? first.index : null);
          driver
            .stream(
              s.id,
              (ev) => {
                if (ev.type === "state") setSession(ev.session);
                else if (ev.type === "frame") setFrame({ src: ev.frame });
                else if (ev.type === "error" && !cancelled) {
                  setError(
                    "The apply session ended (the browser window was closed or it timed out). Press Apply to reopen it.",
                  );
                }
              },
              ctrl.signal,
            )
            .catch(() => {
              /* aborted or stream ended */
            });
        })
        .catch((err) => {
          if (!cancelled) fail(err);
        })
        .finally(() => {
          if (!cancelled) setStarting(false);
        });
    }, 50);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      ctrl.abort();
      const sid = sidRef.current;
      sidRef.current = null;
      if (sid) void driver.close(sid).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, jobUrl, visible, embedded, driver, fail]);

  // Keep the native webview glued to its placeholder (and under overlays).
  useEmbeddedView(placeholderRef, driver, embedded && session != null);

  const fields = session?.fields ?? [];
  const fillIssues = session?.fillIssues ?? [];
  const canUpload = session?.capabilities?.upload === true;
  const navigable = useMemo(() => fields.filter(isNavigable), [fields]);
  const missingRequired = useMemo(
    () => fields.filter((f) => f.required && !hasValue(f) && isNavigable(f)),
    [fields],
  );
  const position = navigable.findIndex((f) => f.index === current);

  const apply = useCallback((res: { session: ApplySession }) => setSession(res.session), []);

  const sid = session?.id;

  const commitText = useCallback(
    (f: ApplyField) => {
      const draft = drafts[f.index];
      if (draft === undefined) return;
      setDrafts((d) => {
        const { [f.index]: _drop, ...rest } = d;
        return rest;
      });
      if (draft === String(f.value ?? "")) return;
      if (!sid) return;
      void run(() => driver.setField(sid, f.index, draft)).then(apply).catch(fail);
    },
    [drafts, sid, run, driver, apply, fail],
  );

  const commitValue = useCallback(
    (f: ApplyField, value: string | boolean) => {
      if (!sid) return;
      setError(null);
      void run(() => driver.setField(sid, f.index, value)).then(apply).catch(fail);
    },
    [sid, run, driver, apply, fail],
  );

  const goTo = useCallback(
    (index: number) => {
      if (!sid) return;
      setCurrent(index);
      void run(() => driver.focusField(sid, index)).then(apply).catch(fail);
    },
    [sid, run, driver, apply, fail],
  );

  const step = useCallback(
    (delta: 1 | -1) => {
      if (!navigable.length) return;
      const from = position === -1 ? (delta === 1 ? -1 : navigable.length) : position;
      const next = navigable[Math.min(navigable.length - 1, Math.max(0, from + delta))];
      if (next) goTo(next.index);
    },
    [navigable, position, goTo],
  );

  const guarded = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      setInfo(null);
      try {
        await fn();
      } catch (err) {
        fail(err);
      } finally {
        setBusy(false);
      }
    },
    [fail],
  );

  const fillFromProfile = useCallback(() => {
    if (!sid) return;
    void guarded(async () => {
      const res = await run(() => driver.fillFromProfile(sid));
      apply(res);
      setInfo(
        res.filled
          ? `Filled ${res.filled} field${res.filled === 1 ? "" : "s"} from your profile.`
          : "Nothing to fill: no empty fields matched your profile.",
      );
    });
  }, [sid, guarded, run, driver, apply]);

  const submit = useCallback(() => {
    if (!sid) return;
    void guarded(async () => {
      apply(await run(() => driver.submit(sid, { confirm: true })));
    });
  }, [sid, guarded, run, driver, apply]);

  const attachCv = useCallback(
    (f: ApplyField, cvId?: string, label?: string) => {
      if (!sid) return;
      void guarded(async () => {
        apply(await run(() => driver.uploadResume(sid, f.index, cvId)));
        setInfo(label ? `Attached ${label}.` : "Attached your CV.");
      });
    },
    [sid, guarded, run, driver, apply],
  );

  /** Write a map of planned answers onto empty fields (and optional resume uploads). */
  const applyPlannedAnswers = useCallback(
    async (
      answers: Record<string, { value: string; needs_confirmation?: boolean }>,
      opts: { cvId?: string; attachResume?: boolean } = {},
    ) => {
      if (!sid) throw new Error("The application page isn't open yet.");
      let filled = 0;
      const skipped: string[] = [];
      // Resolve once by stable key — setField rescans and reshuffles indices.
      const snapshot = sessionRef.current?.fields ?? [];
      const jobs = Object.entries(answers).flatMap(([key, item]) => {
        const index = Number(key);
        const f = snapshot.find((x) => x.index === index);
        if (!f || f.kind === "file" || f.kind === "password" || f.unsupported) return [];
        const raw = item?.value;
        if (raw == null || String(raw).trim() === "") return [];
        return [
          {
            stable: fieldStableKey(f),
            label: f.label || f.name || String(index),
            kind: f.kind,
            raw: String(raw),
          },
        ];
      });
      await guarded(async () => {
        for (const job of jobs) {
          const f = (sessionRef.current?.fields ?? []).find((x) => fieldStableKey(x) === job.stable);
          if (!f) {
            skipped.push(`${job.label}: field gone after form update`);
            continue;
          }
          if (hasValue(f)) {
            skipped.push(job.label);
            continue;
          }
          const value =
            job.kind === "checkbox"
              ? /^(true|yes|1|on|checked)$/i.test(job.raw)
              : job.raw;
          try {
            apply(await run(() => driver.setField(sid, f.index, value)));
            filled += 1;
          } catch (err) {
            skipped.push(`${job.label}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }
        if (opts.attachResume !== false) {
          const resumeField = (sessionRef.current?.fields ?? []).find(
            (f) =>
              f.kind === "file" &&
              !hasValue(f) &&
              !f.unsupported &&
              isResumeLabel(f.label || f.name),
          );
          if (resumeField && sessionRef.current?.capabilities?.upload) {
            try {
              apply(await run(() => driver.uploadResume(sid, resumeField.index, opts.cvId)));
              filled += 1;
            } catch {
              /* leave for manual attach */
            }
          }
        }
        setInfo(
          filled
            ? `Applied ${filled} drafted answer${filled === 1 ? "" : "s"}.`
            : "No drafted answers could be applied.",
        );
      });
      return { filled, skipped };
    },
    [sid, guarded, run, driver, apply],
  );

  // Awaitable operations for the AI assistant. They share the same serialized
  // queue as the rail so the two never interleave on the page.
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const assistantBridge = useMemo<ApplyBridge>(() => {
    const need = () => {
      const id = sessionRef.current?.id;
      if (!id) throw new Error("The application page isn't open yet.");
      return id;
    };
    const take = (next: ApplySession) => {
      sessionRef.current = next;
      setSession(next);
      return next;
    };
    return {
      jobId,
      fields: () => sessionRef.current?.fields ?? [],
      setField: async (index, value) => {
        const id = need();
        const res = await run(() => driver.setField(id, index, value));
        return take(res.session).fields;
      },
      attachCv: async (index, cvId) => {
        const id = need();
        take((await run(() => driver.uploadResume(id, index, cvId))).session);
      },
      autofill: async () => {
        const id = need();
        const res = await run(() => driver.fillFromProfile(id));
        take(res.session);
        return res.filled;
      },
      focus: async (index) => {
        const id = need();
        setCurrent(index);
        take((await run(() => driver.focusField(id, index))).session);
      },
    };
  }, [jobId, run, driver]);

  const sendInput = useCallback(
    (ev: Parameters<ApplyDriver["input"]>[1], after?: () => void) => {
      if (!sid) return;
      void run(() => driver.input(sid, ev))
        .then((res) => {
          apply(res);
          after?.();
        })
        .catch(fail);
    },
    [sid, run, driver, apply, fail],
  );

  const setVisible = useCallback((v: boolean) => {
    writeVisiblePref(v);
    setVisibleState(v);
  }, []);

  return {
    driver,
    embedded,
    session,
    starting,
    error,
    setError,
    busy,
    info,
    setInfo,
    current,
    setCurrent,
    drafts,
    setDrafts,
    frame,
    visible,
    setVisible,
    placement,
    fields,
    fillIssues,
    canUpload,
    navigable,
    missingRequired,
    position,
    commitText,
    commitValue,
    goTo,
    step,
    fillFromProfile,
    submit,
    attachCv,
    applyPlannedAnswers,
    sendInput,
    assistantBridge,
  };
}

export type ApplyState = ReturnType<typeof useApplySession>;
