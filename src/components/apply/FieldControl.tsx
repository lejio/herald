import { Upload } from "lucide-react";
import type { ApplyField } from "@/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { selectClass } from "@/components/form-kit";
import { hasValue, type ApplyState } from "@/components/apply/useApplySession";

/** The editable control for one application field. */
export function FieldControl({
  f,
  state,
  id,
  cvLabel,
  onAttach,
}: {
  f: ApplyField;
  state: ApplyState;
  id: string;
  /** Label of the CV that "Attach" would use. */
  cvLabel?: string;
  onAttach: (f: ApplyField) => void;
}) {
  const { drafts, setDrafts, commitText, commitValue, goTo, current, embedded, busy, session } = state;
  const draft = drafts[f.index];
  const common = {
    id,
    onFocus: () => {
      if (current !== f.index) goTo(f.index);
    },
  };

  if (embedded && f.kind === "file") {
    return (
      <div id={id} className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => onAttach(f)}>
          <Upload />
          {cvLabel ? `Attach ${cvLabel}` : "Attach CV"}
        </Button>
        <span className="truncate text-xs text-muted-foreground">
          {hasValue(f) ? String(f.value) : "No file attached"}
        </span>
      </div>
    );
  }
  if (f.unsupported) {
    return (
      <p id={id} className="text-xs text-muted-foreground">
        {f.kind === "file"
          ? session?.visible
            ? "Attach the file in the browser window."
            : "File uploads aren't supported here. Attach it on the original posting."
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
        />
      );
    case "select":
      return (
        <select
          {...common}
          className={selectClass}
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
