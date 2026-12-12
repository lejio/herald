import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Loader2, Upload } from "lucide-react";
import type { ApplyField } from "@/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { selectClass } from "@/components/form-kit";
import { hasValue, type ApplyState } from "@/components/apply/useApplySession";
import { isResumeLabel } from "../../../shared/apply-core.mjs";
import { cn } from "@/lib/utils";

/** The editable control for one application field. */
export function FieldControl({
  f,
  state,
  id,
  onAttach,
  draftHighlight,
}: {
  f: ApplyField;
  state: ApplyState;
  id: string;
  onAttach: (f: ApplyField) => void;
  /** Planner wants confirmation on this field. */
  draftHighlight?: boolean;
}) {
  const { drafts, setDrafts, commitText, commitValue, goTo, loadSelectOptions, current, busy, session } =
    state;
  const draft = drafts[f.index];
  const canUpload = session?.capabilities?.upload === true;
  const common = {
    id,
    onFocus: () => {
      if (current !== f.index) goTo(f.index);
    },
    className: draftHighlight ? "ring-2 ring-amber-400/70" : undefined,
  };

  if (f.kind === "file") {
    const resume = isResumeLabel(f.label || f.name);
    if (canUpload && resume) {
      return (
        <div id={id} className="flex flex-wrap items-center gap-3">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onAttach(f)}>
            <Upload />
            Attach
          </Button>
          <span className="truncate text-xs text-muted-foreground">
            {hasValue(f) ? String(f.value) : "No file attached"}
          </span>
        </div>
      );
    }
    return (
      <p id={id} className="text-xs text-muted-foreground">
        {resume
          ? canUpload
            ? "Attach the résumé in the page if the button fails."
            : session?.visible
              ? "Attach the CV in the browser window."
              : "File uploads aren't available here. Attach it on the original posting."
          : "This isn't a résumé field — attach the file in the page yourself."}
        {hasValue(f) ? ` Current: ${String(f.value)}` : ""}
      </p>
    );
  }
  if (f.unsupported) {
    return (
      <p id={id} className="text-xs text-muted-foreground">
        {session?.visible ? "Fill this one in the browser window." : "Can't be filled here."}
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
        />
      );
    case "select":
      return (
        <SelectControl
          f={f}
          id={id}
          draftHighlight={draftHighlight}
          busy={busy}
          current={current}
          goTo={goTo}
          loadSelectOptions={loadSelectOptions}
          commitValue={commitValue}
        />
      );
    case "radio":
      return (
        <div id={id} role="radiogroup" aria-label={f.label} className="flex flex-wrap gap-1.5">
          {(f.options ?? []).map((o) => {
            const on = String(f.value) === o.value;
            return (
              <label
                key={o.value}
                className={
                  "cursor-pointer rounded-full border px-3.5 py-1.5 text-sm transition-colors " +
                  (on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input hover:bg-muted")
                }
              >
                <input
                  type="radio"
                  className="sr-only"
                  name={`apply-radio-${f.index}`}
                  checked={on}
                  onChange={() => commitValue(f, o.value)}
                  onFocus={common.onFocus}
                />
                {o.label}
              </label>
            );
          })}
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
        />
      );
  }
}

/**
 * Custom dropdown so options can load after open without a second click.
 * Native <select> paints its menu before async options arrive, which forced a re-open.
 */
function SelectControl({
  f,
  id,
  draftHighlight,
  busy,
  current,
  goTo,
  loadSelectOptions,
  commitValue,
}: {
  f: ApplyField;
  id: string;
  draftHighlight?: boolean;
  busy: boolean;
  current: number | null;
  goTo: (index: number) => void;
  loadSelectOptions: (f: ApplyField, opts?: { force?: boolean }) => void | Promise<void>;
  commitValue: (f: ApplyField, value: string | boolean) => void;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const options = f.options ?? [];
  const needsLoad = options.length === 0;
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const inFlight = useRef(false);
  const fieldRef = useRef(f);
  fieldRef.current = f;
  const loadRef = useRef(loadSelectOptions);
  loadRef.current = loadSelectOptions;

  useEffect(() => {
    setFailed(false);
    setOpen(false);
  }, [f.index]);

  useEffect(() => {
    if (!needsLoad) setFailed(false);
  }, [needsLoad]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const requestOptions = useCallback((force = false) => {
    const field = fieldRef.current;
    if (inFlight.current) return Promise.resolve();
    if (!force && (field.options?.length ?? 0) > 0) return Promise.resolve();
    inFlight.current = true;
    setLoading(true);
    setFailed(false);
    return Promise.resolve(loadRef.current(field, { force }))
      .catch(() => {
        setFailed(true);
      })
      .finally(() => {
        inFlight.current = false;
        setLoading(false);
      });
  }, []);

  const openMenu = () => {
    if (current !== f.index) goTo(f.index);
    setOpen(true);
    if (needsLoad) void requestOptions(false);
  };

  const value = String(f.value ?? "");
  const selected =
    options.find((o) => o.value === value || o.label === value) ??
    (value ? { value, label: value } : null);

  return (
    <div ref={rootRef} className="relative space-y-1">
      <button
        type="button"
        id={id}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={busy}
        className={cn(
          selectClass,
          "flex items-center justify-between gap-2 text-left",
          draftHighlight && "ring-2 ring-amber-400/70",
          !selected && "text-muted-foreground",
        )}
        onClick={() => (open ? setOpen(false) : openMenu())}
      >
        <span className="min-w-0 flex-1 truncate">
          {loading && needsLoad ? "Loading options…" : selected?.label || selected?.value || "Select…"}
        </span>
        {loading ? <Loader2 className="size-4 shrink-0 animate-spin opacity-70" /> : <ChevronDown className="size-4 shrink-0 opacity-70" />}
      </button>

      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label={f.label || "Options"}
          className="absolute z-30 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-border bg-popover py-1 text-popover-foreground shadow-md"
        >
          {loading && needsLoad ? (
            <p className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
              <Loader2 className="size-3.5 animate-spin" /> Loading from the page…
            </p>
          ) : null}
          {failed && needsLoad ? (
            <button
              type="button"
              className="block w-full px-3 py-2 text-left text-xs text-destructive hover:bg-muted"
              onClick={() => void requestOptions(true)}
            >
              Couldn&apos;t load — click to retry
            </button>
          ) : null}
          {!needsLoad || options.length > 0 ? (
            <>
              <button
                type="button"
                role="option"
                aria-selected={!selected}
                className="block w-full truncate px-3 py-1.5 text-left text-sm text-muted-foreground hover:bg-muted"
                onClick={() => {
                  commitValue(f, "");
                  setOpen(false);
                }}
              >
                Select…
              </button>
              {options.map((o) => {
                const on = selected?.value === o.value || selected?.label === o.label;
                return (
                  <button
                    key={`${o.value}::${o.label}`}
                    type="button"
                    role="option"
                    aria-selected={on}
                    className={cn(
                      "block w-full truncate px-3 py-1.5 text-left text-sm hover:bg-muted",
                      on && "bg-accent text-accent-foreground",
                    )}
                    onClick={() => {
                      commitValue(f, o.value);
                      setOpen(false);
                    }}
                  >
                    {o.label || o.value || "—"}
                  </button>
                );
              })}
            </>
          ) : null}
          {f.combobox && !needsLoad ? (
            <button
              type="button"
              className="block w-full border-t border-border px-3 py-1.5 text-left text-xs text-muted-foreground hover:bg-muted"
              onClick={() => void requestOptions(true)}
            >
              Reload options from page
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
