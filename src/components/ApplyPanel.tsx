import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ExternalLink,
  Loader2,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import type { ApplyField, ApplySession, InboxJob } from "../api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { Kbd } from "@/components/Kbd";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { boundsFromRect, useEmbeddedView } from "@/hooks/useEmbeddedView";
import { createApplyDriver } from "@/lib/apply-driver";
import { currentPlacement } from "@/lib/apply-window";
import { cn } from "@/lib/utils";

/** Map a click on the scaled preview image to page (viewport) coordinates. */
export function mapPreviewClick(
  click: { clientX: number; clientY: number },
  rect: { left: number; top: number; width: number; height: number },
  viewport: { w: number; h: number },
): { x: number; y: number } | null {
  if (rect.width <= 0 || rect.height <= 0) return null;
  const x = ((click.clientX - rect.left) / rect.width) * viewport.w;
  const y = ((click.clientY - rect.top) / rect.height) * viewport.h;
  if (x < 0 || y < 0 || x > viewport.w || y > viewport.h) return null;
  return { x: Math.round(x), y: Math.round(y) };
}

const VISIBLE_PREF_KEY = "px.applyVisibleBrowser";

/** Show the real browser window by default; remember the user's choice. */
function readVisiblePref(): boolean {
  try {
    return localStorage.getItem(VISIBLE_PREF_KEY) !== "0";
  } catch {
    return true;
  }
}

function hasValue(f: ApplyField): boolean {
  return f.kind === "checkbox" ? f.value === true : String(f.value ?? "").trim() !== "";
}

function isNavigable(f: ApplyField): boolean {
  return !f.unsupported;
}

const controlClass =
  "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export function ApplyPanel({
  job,
  onClose,
  onMarkApplied,
}: {
  job: InboxJob;
  onClose: () => void;
  /** Called only when the user chooses it after a successful submit. */
  onMarkApplied?: () => void;
}) {
  const [session, setSession] = useState<ApplySession | null>(null);
  const [starting, setStarting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<string | null>(null);
  const [current, setCurrent] = useState<number | null>(null);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [frame, setFrame] = useState<{ src: string } | null>(null);
  const [typeText, setTypeText] = useState("");
  const [visible, setVisible] = useState(readVisiblePref);
  const [placement, setPlacement] = useState<"hidden" | "beside" | "half" | "unknown">("beside");
  const driver = useMemo(() => createApplyDriver(), []);
  const embedded = driver.embedded;
  const placeholderRef = useRef<HTMLDivElement>(null);
  const sidRef = useRef<string | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const imgRef = useRef<HTMLImageElement>(null);

  /** Serialize mutating calls so blur-commit then focus/next stay in order. */
  const run = useCallback(<T,>(fn: () => Promise<T>): Promise<T> => {
    const p = chain.current.then(fn);
    chain.current = p.catch(() => {});
    return p;
  }, []);

  const fail = useCallback((err: unknown) => {
    setError(err instanceof Error ? err.message : String(err));
  }, []);

  // Open the application (embedded view, real window or hidden Obscura);
  // always close it again on unmount or when the mode changes.
  useEffect(() => {
    if (job.id == null) {
      setStarting(false);
      setError("This job can't be applied to from here (no id).");
      return;
    }
    const jobId = job.id;
    let cancelled = false;
    const ctrl = new AbortController();
    setSession(null);
    setFrame(null);
    setDrafts({});
    setError(null);
    setInfo(null);
    setConfirming(false);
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
          { id: jobId, url: job.url },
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
          driver.stream(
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
          ).catch(() => {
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
  }, [job.id, job.url, visible, embedded, driver, fail]);

  // Keep the native webview glued to its placeholder (and under overlays).
  useEmbeddedView(placeholderRef, driver, embedded && session != null);

  // Keep the "current" field's row in view and focused in the panel.
  useEffect(() => {
    if (current == null) return;
    const el = document.getElementById(`apply-input-${current}`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [current]);

  const fields = session?.fields ?? [];
  const navigable = useMemo(() => fields.filter(isNavigable), [fields]);
  const missingRequired = fields.filter((f) => f.required && !hasValue(f) && isNavigable(f));
  const position = navigable.findIndex((f) => f.index === current);

  function apply(res: { session: ApplySession }) {
    setSession(res.session);
  }

  function commitText(f: ApplyField) {
    const draft = drafts[f.index];
    if (draft === undefined) return;
    setDrafts((d) => {
      const { [f.index]: _drop, ...rest } = d;
      return rest;
    });
    if (draft === String(f.value ?? "")) return;
    const sid = session?.id;
    if (!sid) return;
    void run(() => driver.setField(sid, f.index, draft))
      .then(apply)
      .catch(fail);
  }

  function commitValue(f: ApplyField, value: string | boolean) {
    const sid = session?.id;
    if (!sid) return;
    setError(null);
    void run(() => driver.setField(sid, f.index, value))
      .then(apply)
      .catch(fail);
  }

  function goTo(index: number) {
    const sid = session?.id;
    if (!sid) return;
    setCurrent(index);
    // Commit any in-flight edit first (blur handles it), then move the page focus.
    void run(() => driver.focusField(sid, index))
      .then(apply)
      .catch(fail);
    window.setTimeout(() => {
      document.getElementById(`apply-input-${index}`)?.focus?.();
    }, 0);
  }

  function step(delta: 1 | -1) {
    if (!navigable.length) return;
    const from = position === -1 ? (delta === 1 ? -1 : navigable.length) : position;
    const next = navigable[Math.min(navigable.length - 1, Math.max(0, from + delta))];
    if (next) goTo(next.index);
  }

  async function guarded(fn: () => Promise<void>) {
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
  }

  function fillFromProfile() {
    const sid = session?.id;
    if (!sid) return;
    void guarded(async () => {
      const res = await run(() => driver.fillFromProfile(sid));
      apply(res);
      setInfo(
        res.filled
          ? `Filled ${res.filled} field${res.filled === 1 ? "" : "s"} from your profile.`
          : "Nothing to fill — no empty fields matched your profile.",
      );
    });
  }

  function submit() {
    const sid = session?.id;
    if (!sid) return;
    setConfirming(false);
    void guarded(async () => {
      apply(await run(() => driver.submit(sid, { confirm: true })));
    });
  }

  function sendInput(
    ev: Parameters<typeof driver.input>[1],
    after?: () => void,
  ) {
    const sid = session?.id;
    if (!sid) return;
    void run(() => driver.input(sid, ev))
      .then((res) => {
        apply(res);
        after?.();
      })
      .catch(fail);
  }

  function onPreviewClick(e: React.MouseEvent<HTMLImageElement>) {
    if (!session || !imgRef.current) return;
    const pt = mapPreviewClick(
      e,
      imgRef.current.getBoundingClientRect(),
      session.viewport,
    );
    if (pt) sendInput({ type: "click", ...pt });
  }

  function uploadResume(f: ApplyField) {
    const sid = session?.id;
    if (!sid) return;
    void guarded(async () => {
      apply(await run(() => driver.uploadResume(sid, f.index)));
      setInfo("Attached your resume.");
    });
  }

  function openOriginal() {
    if (job.url) window.open(job.url, "_blank", "noopener,noreferrer");
  }

  function renderControl(f: ApplyField) {
    const id = `apply-input-${f.index}`;
    const draft = drafts[f.index];
    const common = {
      id,
      onFocus: () => {
        if (current !== f.index) goTo(f.index);
      },
    };
    if (embedded && f.kind === "file") {
      return (
        <div id={id} className="flex items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => uploadResume(f)}
            className="gap-1"
          >
            <Upload />
            Attach resume
          </Button>
          <span className="truncate text-[11px] text-muted-foreground">
            {hasValue(f) ? String(f.value) : "No file attached"}
          </span>
        </div>
      );
    }
    if (f.unsupported) {
      return (
        <p id={id} className="text-[11px] text-muted-foreground">
          {f.kind === "file"
            ? session?.visible
              ? "Attach the file in the browser window."
              : "File uploads aren't supported here — attach it on the original posting."
            : session?.visible
              ? "Fill this one in the browser window."
              : "Can't be filled here."}
        </p>
      );
    }
    switch (f.kind) {
      case "textarea":
        return (
          <Textarea
            {...common}
            rows={4}
            value={draft ?? String(f.value ?? "")}
            onChange={(e) => setDrafts((d) => ({ ...d, [f.index]: e.target.value }))}
            onBlur={() => commitText(f)}
            className="min-h-20 text-sm"
          />
        );
      case "select":
        return (
          <select
            {...common}
            className={controlClass}
            value={String(f.value ?? "")}
            onChange={(e) => commitValue(f, e.target.value)}
          >
            {(f.options ?? []).map((o) => (
              <option key={o.value} value={o.value}>
                {o.label || "—"}
              </option>
            ))}
          </select>
        );
      case "radio":
        return (
          <div id={id} role="radiogroup" aria-label={f.label} className="space-y-1">
            {(f.options ?? []).map((o) => (
              <label key={o.value} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`apply-radio-${f.index}`}
                  checked={String(f.value) === o.value}
                  onChange={() => commitValue(f, o.value)}
                  onFocus={common.onFocus}
                />
                {o.label}
              </label>
            ))}
          </div>
        );
      case "checkbox":
        return (
          <Checkbox
            id={id}
            checked={f.value === true}
            onCheckedChange={(v) => commitValue(f, v === true)}
            aria-label={f.label}
          />
        );
      default:
        return (
          <Input
            {...common}
            type={f.kind === "date" || f.kind === "time" || f.kind === "month" ? f.kind : "text"}
            inputMode={
              f.kind === "email" ? "email" : f.kind === "tel" ? "tel" : f.kind === "number" ? "numeric" : undefined
            }
            value={draft ?? String(f.value ?? "")}
            onChange={(e) => setDrafts((d) => ({ ...d, [f.index]: e.target.value }))}
            onBlur={() => commitText(f)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            className="h-8 text-sm"
          />
        );
    }
  }

  const result = session?.submitResult ?? null;
  const submitted = session?.status === "submitted";
  let host = "";
  try {
    host = new URL(session?.pageUrl || job.url).host;
  } catch {
    /* ignore */
  }

  return (
    <div className="flex max-h-[calc(100vh-1.5rem)] flex-col lg:h-full lg:max-h-none">
      <div className="space-y-2 border-b border-border p-3">
        <div className="flex items-start gap-2">
          <CompanyLogo name={job.company || "?"} size={22} />
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-snug font-medium">Apply · {job.role}</p>
            <p className="truncate text-xs text-muted-foreground">
              {job.company}
              {host ? ` · ${host}` : ""}
            </p>
          </div>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onClose}
            className="gap-1"
            aria-label="Close apply"
          >
            <X className="size-3" aria-hidden />
            <Kbd className="h-4 min-w-4">Esc</Kbd>
          </Button>
        </div>
        {embedded ? null : (
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <input
            type="checkbox"
            checked={visible}
            onChange={(e) => {
              try {
                localStorage.setItem(VISIBLE_PREF_KEY, e.target.checked ? "1" : "0");
              } catch {
                /* storage unavailable */
              }
              setVisible(e.target.checked);
            }}
          />
          Show browser window beside this app
        </label>
        )}
        {session && fields.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy || position <= 0}
              onClick={() => step(-1)}
              aria-label="Previous field"
            >
              <ArrowLeft />
              Prev
            </Button>
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={busy || (position !== -1 && position >= navigable.length - 1)}
              onClick={() => step(1)}
              aria-label="Next field"
            >
              Next
              <ArrowRight />
            </Button>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {position >= 0 ? `Field ${position + 1} of ${navigable.length}` : `${navigable.length} fields`}
              {missingRequired.length ? ` · ${missingRequired.length} required left` : ""}
            </span>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              disabled={busy}
              onClick={fillFromProfile}
              className="ml-auto gap-1"
            >
              <Sparkles />
              Fill from profile
            </Button>
          </div>
        ) : null}
      </div>

      {embedded ? (
        <div
          ref={placeholderRef}
          data-testid="apply-webview"
          className="relative mx-3 mt-2 h-[360px] shrink-0 overflow-hidden rounded-md border border-border bg-muted/20 lg:h-auto lg:min-h-[260px] lg:flex-[3]"
        >
          <p className="absolute inset-0 flex items-center justify-center px-4 text-center text-xs text-muted-foreground">
            {starting ? "Opening the application…" : "The application page appears here."}
          </p>
        </div>
      ) : null}

      <div
        className={cn(
          "min-h-0 space-y-3 overflow-y-auto overscroll-contain p-3",
          embedded ? "max-h-64 shrink-0 lg:max-h-none lg:flex-[2]" : "flex-1",
        )}
        data-testid="apply-body"
      >
        {starting ? (
          <p
            className="flex items-center gap-2 text-xs text-muted-foreground"
            role="status"
          >
            <Loader2 className="size-3.5 animate-spin" aria-hidden />
            Opening the application…
          </p>
        ) : null}

        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {info ? (
          <p className="text-xs text-muted-foreground" role="status">
            {info}
          </p>
        ) : null}
        {session?.notice ? (
          <p className="text-xs text-muted-foreground" role="status">
            {session.notice}
          </p>
        ) : null}
        {session?.embedded ? (
          <p className="text-xs text-muted-foreground">
            Fill fields here or directly in the page — both stay in sync. Sign in or solve any
            CAPTCHA in the page itself.
          </p>
        ) : null}
        {session?.visible ? (
          <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
            <p className="font-medium">Open in its own browser window</p>
            <p className="mt-0.5 text-muted-foreground">
              Fill fields here or directly in that window — both stay in sync.
              Attach files (resume), sign in, or solve any CAPTCHA there.
              {placement === "half"
                ? " There wasn't room beside this app, so the window opened on the right half of the screen — drag or resize it to sit beside Project X."
                : placement === "unknown"
                  ? " Couldn't measure this window, so the browser opened where it was last — drag it beside Project X. It remembers the spot next time."
                  : ""}
            </p>
          </div>
        ) : null}

        {session?.status === "no_form" || session?.status === "error" ? (
          <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
            <p className="font-medium">
              {session.status === "error" ? "Couldn't open the page." : "No application form found."}
            </p>
            {session.message ? (
              <p className="mt-0.5 text-muted-foreground">{session.message}</p>
            ) : null}
          </div>
        ) : null}

        {session?.capabilities.screenshot ? (
          <div className="space-y-1.5">
            {frame ? (
              <img
                ref={imgRef}
                src={`data:image/jpeg;base64,${frame.src}`}
                alt="Live application page"
                className="w-full cursor-pointer rounded-md border border-border"
                onClick={onPreviewClick}
              />
            ) : (
              <p className="text-xs text-muted-foreground">Loading preview…</p>
            )}
            <form
              className="flex gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!typeText) return;
                sendInput({ type: "type", text: typeText }, () => setTypeText(""));
              }}
            >
              <Input
                value={typeText}
                onChange={(e) => setTypeText(e.target.value)}
                placeholder="Type into the focused element…"
                aria-label="Type into page"
                className="h-7 text-xs"
              />
              <Button type="submit" size="sm" variant="outline" disabled={!typeText}>
                Type
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => sendInput({ type: "key", key: "Tab" })}
              >
                Tab
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => sendInput({ type: "key", key: "Enter" })}
              >
                Enter
              </Button>
            </form>
          </div>
        ) : null}

        {fields.length > 0 ? (
          <ul className="space-y-2.5" aria-label="Application fields">
            {fields.map((f) => {
              const active = f.index === current;
              return (
                <li
                  key={`${f.index}-${f.name}`}
                  className={cn(
                    "rounded-md border px-2.5 py-2",
                    active ? "border-primary/60 bg-primary/5" : "border-border",
                  )}
                  data-active={active || undefined}
                >
                  <label
                    htmlFor={`apply-input-${f.index}`}
                    className="mb-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground"
                  >
                    <span className="truncate">{f.label || f.name || "Field"}</span>
                    {f.required ? (
                      <span className="text-destructive" aria-label="required">
                        *
                      </span>
                    ) : null}
                    {hasValue(f) ? (
                      <Check className="ml-auto size-3 text-emerald-500" aria-hidden />
                    ) : null}
                  </label>
                  {renderControl(f)}
                </li>
              );
            })}
          </ul>
        ) : null}

        {result ? (
          <div
            role="status"
            className={cn(
              "rounded-md border p-2.5 text-xs",
              result.outcome === "submitted"
                ? "border-emerald-500/40 bg-emerald-500/10"
                : "border-border bg-muted/30",
            )}
          >
            <p className="font-medium">
              {result.outcome === "submitted"
                ? "Application submitted"
                : result.outcome === "blocked"
                  ? "Not submitted"
                  : "Submitted — unconfirmed"}
            </p>
            <p className="mt-0.5 text-muted-foreground">{result.message}</p>
            {result.outcome !== "blocked" && onMarkApplied ? (
              <Button
                type="button"
                size="xs"
                className="mt-2"
                disabled={busy}
                onClick={onMarkApplied}
              >
                Mark as applied
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="space-y-2 border-t border-border px-3 py-2">
        {confirming ? (
          <div
            role="alertdialog"
            aria-label="Confirm submission"
            className="space-y-2 rounded-md border border-border bg-muted/30 p-2.5 text-xs"
          >
            <p>
              Submit this application to <strong>{job.company || "the employer"}</strong>
              ? This sends it for real.
              {missingRequired.length
                ? ` ${missingRequired.length} required field${missingRequired.length === 1 ? " is" : "s are"} still empty.`
                : ""}
            </p>
            <div className="flex gap-1.5">
              <Button type="button" size="xs" disabled={busy} onClick={submit}>
                Confirm submit
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setConfirming(false)}
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="xs"
            disabled={
              busy ||
              confirming ||
              submitted ||
              !session ||
              !session.submitLabel ||
              fields.length === 0
            }
            onClick={() => setConfirming(true)}
          >
            {busy ? <Loader2 className="animate-spin" /> : null}
            Submit application
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={openOriginal}
            className="gap-1"
          >
            <ExternalLink />
            Open original
          </Button>
          <span className="ml-auto text-[10px] text-muted-foreground">
            Nothing is sent until you confirm.
          </span>
        </div>
      </div>
    </div>
  );
}
