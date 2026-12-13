import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { api, type ApplyField, type ApplySession, type InboxJob } from "@/api";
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
  const jobRole = job.role;

  /** Serialize mutating calls so blur-commit then focus/next stay in order. */
  const run = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.current.then(fn);
    chain.current = p.catch(() => {});
    return p;
  }, []);

  const fail = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  // True after unmount so an in-flight start doesn't attach to a dead tree.
  // Job switches intentionally do NOT close here — driver.start replaces the
  // session and reuses the browser/webview (closing forced a resize every job).
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      const sid = sidRef.current;
      sidRef.current = null;
      if (sid) void driver.close(sid).catch(() => {});
    };
  }, [driver]);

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
        if (cancelled || !aliveRef.current) return null;
        setPlacement(!visible ? "hidden" : place ? (place.beside ? "beside" : "half") : "unknown");
        const bounds =
          embedded && placeholderRef.current
            ? boundsFromRect(placeholderRef.current.getBoundingClientRect())
            : null;
        return driver.start(
          { id: jobId, url: jobUrl, role: jobRole },
          { visible, placement: place?.rect ?? null, bounds },
        );
      })()
        .then((res) => {
          if (!res) return;
          const s = res.session;
          if (!aliveRef.current) {
            // Unmounted before start finished — nothing else will close this.
            void driver.close(s.id).catch(() => {});
            return;
          }
          // Superseded by a newer job start. Do not close — the replacement
          // start reuses the browser/webview (closing forced a resize every job).
          if (cancelled) return;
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
                if (cancelled || !aliveRef.current) return;
                if (ev.type === "state") setSession(ev.session);
                else if (ev.type === "frame") setFrame({ src: ev.frame });
                else if (ev.type === "error") {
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
          if (!cancelled && aliveRef.current) fail(err);
        })
        .finally(() => {
          if (!cancelled && aliveRef.current) setStarting(false);
        });
    }, 50);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, jobUrl, jobRole, visible, embedded, driver, fail]);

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

  const sessionRef = useRef(session);
  sessionRef.current = session;

  const apply = useCallback((res: { session: ApplySession }) => {
    sessionRef.current = res.session;
    setSession(res.session);
  }, []);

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

  /**
   * Load dropdown options for a select/combobox into the session field.
   * Pass `force` to re-open the page menu (clears a bad cached list).
   */
  const loadSelectOptions = useCallback(
    async (f: ApplyField, opts?: { force?: boolean }) => {
      if (!sid) return;
      if (f.kind !== "select" && f.kind !== "radio") return;
      if (f.options?.length && !f.combobox && !opts?.force) return;
      // Drop a prior bad cache so listFieldOptions re-collects for comboboxes.
      if (opts?.force && f.combobox) {
        const live = sessionRef.current?.fields.find((x) => x.index === f.index);
        if (live) live.options = [];
      }
      const res = await run(() => driver.listFieldOptions(sid, f.index));
      apply(res);
      const updated = res.session.fields.find((x) => x.index === f.index);
      if (!(updated?.options && updated.options.length)) {
        throw new Error(`No options found for “${f.label || f.name || "field"}”.`);
      }
    },
    [sid, run, driver, apply],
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

  const submit = useCallback(
    (opts?: { force?: boolean }) => {
      if (!sid) return;
      void guarded(async () => {
        apply(await run(() => driver.submit(sid, { confirm: true, force: opts?.force })));
      });
    },
    [sid, guarded, run, driver, apply],
  )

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

  /** Write planned answers onto empty fields (caller owns busy/error UI). */
  const writePlannedAnswers = useCallback(
    async (
      sidNow: string,
      answers: Record<string, { value: string; needs_confirmation?: boolean }>,
      opts: { cvId?: string; attachResume?: boolean } = {},
    ) => {
      let filled = 0;
      const skipped: string[] = [];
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
      for (const item of jobs) {
        const f = (sessionRef.current?.fields ?? []).find((x) => fieldStableKey(x) === item.stable);
        if (!f) {
          skipped.push(`${item.label}: field gone after form update`);
          continue;
        }
        if (hasValue(f)) {
          skipped.push(item.label);
          continue;
        }
        const value =
          item.kind === "checkbox" ? /^(true|yes|1|on|checked)$/i.test(item.raw) : item.raw;
        try {
          apply(await run(() => driver.setField(sidNow, f.index, value)));
          filled += 1;
        } catch (err) {
          skipped.push(`${item.label}: ${err instanceof Error ? err.message : String(err)}`);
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
            apply(await run(() => driver.uploadResume(sidNow, resumeField.index, opts.cvId)));
            filled += 1;
          } catch {
            /* leave for manual attach */
          }
        }
      }
      return { filled, skipped };
    },
    [run, driver, apply],
  );

  /** Write a map of planned answers onto empty fields (and optional resume uploads). */
  const applyPlannedAnswers = useCallback(
    async (
      answers: Record<string, { value: string; needs_confirmation?: boolean }>,
      opts: { cvId?: string; attachResume?: boolean } = {},
    ) => {
      if (!sid) throw new Error("The application page isn't open yet.");
      let result = { filled: 0, skipped: [] as string[] };
      await guarded(async () => {
        result = await writePlannedAnswers(sid, answers, opts);
        setInfo(
          result.filled
            ? `Applied ${result.filled} drafted answer${result.filled === 1 ? "" : "s"}.`
            : "No drafted answers could be applied.",
        );
      });
      return result;
    },
    [sid, guarded, writePlannedAnswers],
  );

  /** Attach the selected CV to the first empty résumé file field when upload is supported. */
  const attachSelectedCv = useCallback(
    async (sidNow: string, cvId?: string) => {
      const resumeField = (sessionRef.current?.fields ?? []).find(
        (f) =>
          f.kind === "file" &&
          !hasValue(f) &&
          !f.unsupported &&
          isResumeLabel(f.label || f.name),
      );
      if (!resumeField || !sessionRef.current?.capabilities?.upload) return 0;
      try {
        apply(await run(() => driver.uploadResume(sidNow, resumeField.index, cvId)));
        return 1;
      } catch {
        return 0;
      }
    },
    [run, driver, apply],
  );

  /**
   * One Fill: profile autofill → attach CV → AI draft for remaining empties → write drafts.
   * Soft-fails the AI step if Codex/ChatGPT isn't ready (keeps profile fills + CV attach).
   */
  const fillAll = useCallback(
    (opts: { jobId?: number | null; cvId?: string } = {}) => {
      if (!sid) return;
      void guarded(async () => {
        const profileRes = await run(() => driver.fillFromProfile(sid));
        apply(profileRes);
        let filled = profileRes.filled;
        filled += await attachSelectedCv(sid, opts.cvId);

        if (opts.jobId == null) {
          setInfo(
            filled
              ? `Filled ${filled} field${filled === 1 ? "" : "s"}.`
              : "Nothing to fill from your profile.",
          );
          return;
        }

        const live = sessionRef.current?.fields ?? [];
        const empties = live.filter((f) => !hasValue(f) && !f.unsupported && f.kind !== "password");
        if (!empties.length) {
          setInfo(filled ? `Filled ${filled} field${filled === 1 ? "" : "s"}.` : "Nothing left to fill.");
          return;
        }

        try {
          const planned = await api.planApplyAnswers({
            jobId: opts.jobId,
            cvId: opts.cvId,
            fields: live.map((f) => ({
              index: f.index,
              kind: f.kind,
              label: f.label || f.name,
              required: f.required,
              options: f.options,
              value: f.value,
              filled: hasValue(f),
              combobox: f.combobox,
            })),
          });
          // Merge any in-progress rail drafts over planner values.
          const merged = { ...planned.answers };
          for (const [k, v] of Object.entries(merged)) {
            const idx = Number(k);
            const f = live.find((x) => x.index === idx);
            if (!f) continue;
            const draft = drafts[idx];
            if (draft != null && f.kind !== "checkbox" && f.kind !== "radio" && f.kind !== "select") {
              merged[k] = { ...v, value: draft };
            }
          }
          // Resume already attached above; skip a second upload attempt.
          const written = await writePlannedAnswers(sid, merged, {
            cvId: opts.cvId,
            attachResume: false,
          });
          filled += written.filled;
          setInfo(
            filled
              ? `Filled ${filled} field${filled === 1 ? "" : "s"}.`
              : "Nothing to fill for the empty fields.",
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          // Surface the real failure. Only rewrite the old ChatGPT-only assistant
          // gate into a provider-agnostic hint when the server still says that.
          const chatOnlyGate =
            /Codex CLI can't be used for chat|choose the ChatGPT API/i.test(msg);
          setError(
            chatOnlyGate
              ? "AI draft needs Codex CLI or ChatGPT API in Settings (restart the bridge if you just switched)."
              : msg,
          );
          setInfo(
            filled
              ? `Filled ${filled} field${filled === 1 ? "" : "s"} from your profile.`
              : null,
          );
        }
      });
    },
    [sid, guarded, run, driver, apply, writePlannedAnswers, drafts, attachSelectedCv],
  );

  // Awaitable operations for the AI assistant. They share the same serialized
  // queue as the rail so the two never interleave on the page.
  const assistantBridge = useMemo<ApplyBridge>(() => {
    const need = () => {
      const id = sessionRef.current?.id;
      if (!id) throw new Error("The application page isn't open yet.");
      return id;
    };
    const take = (next: ApplySession) => {
      apply({ session: next });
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
  }, [jobId, run, driver, apply]);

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
    loadSelectOptions,
    fillFromProfile,
    fillAll,
    submit,
    attachCv,
    applyPlannedAnswers,
    sendInput,
    assistantBridge,
  };
}

export type ApplyState = ReturnType<typeof useApplySession>;
