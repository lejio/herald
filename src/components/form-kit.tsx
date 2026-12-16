import { useId, type ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { Option } from "@/lib/profile-options";

export function Field({
  label,
  hint,
  error,
  htmlFor,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  htmlFor?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={htmlFor} className="text-[13px] font-medium">
        {label}
      </Label>
      {children}
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : hint ? (
        <p className="text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function TextField({
  label,
  value,
  onChange,
  hint,
  error,
  className,
  multiline,
  rows,
  ...rest
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  error?: string | null;
  className?: string;
  multiline?: boolean;
  rows?: number;
} & Omit<React.ComponentProps<"input">, "onChange" | "value">) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id} className={className}>
      {multiline ? (
        <Textarea
          id={id}
          rows={rows ?? 3}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          placeholder={rest.placeholder}
        />
      ) : (
        <Input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          {...rest}
        />
      )}
    </Field>
  );
}

export const selectClass =
  "h-10 w-full rounded-xl border border-input bg-transparent px-3 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:[&>option]:bg-popover";

export function SelectField({
  label,
  value,
  onChange,
  options,
  placeholder = "Select…",
  hint,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  placeholder?: string;
  hint?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} htmlFor={id} className={className}>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={selectClass}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </Field>
  );
}

/** Pill choice group (Yes / No, or a short list). Click the active one again to clear. */
export function ChoiceField({
  label,
  value,
  onChange,
  options,
  hint,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  hint?: string;
  className?: string;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} className={className}>
      <div role="radiogroup" aria-labelledby={id} className="flex flex-wrap gap-1.5">
        <span id={id} className="sr-only">
          {label}
        </span>
        {options.map((o) => {
          const on = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(on ? "" : o.value)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-sm transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                on
                  ? "border-primary bg-primary text-primary-foreground shadow-[0_2px_10px_-3px_var(--glow)]"
                  : "border-input bg-transparent text-foreground/80 hover:bg-muted",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </Field>
  );
}

export function FormGrid({
  children,
  cols = 2,
  className,
}: {
  children: ReactNode;
  cols?: 1 | 2 | 3;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid gap-4",
        cols === 2 && "sm:grid-cols-2",
        cols === 3 && "sm:grid-cols-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Titled form block, either in its own card or as a row in a shared panel. */
export function Section({
  id,
  title,
  description,
  icon,
  actions,
  children,
  layout = "card",
}: {
  id?: string;
  title: string;
  description?: string;
  icon?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  layout?: "card" | "row";
}) {
  return (
    <section
      id={id}
      className={cn(
        layout === "card" && "surface scroll-mt-24 p-5 sm:p-6",
        layout === "row" && "grid min-w-0 scroll-mt-5 gap-5 p-5 sm:p-7 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-8",
      )}
    >
      <header className={cn(
        "flex items-start justify-between gap-3",
        layout === "card" ? "mb-5" : "lg:flex-col",
      )}>
        <div className="flex items-start gap-3">
          {icon ? (
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              {icon}
            </span>
          ) : null}
          <div>
            <h2 className="text-base font-semibold tracking-tight">{title}</h2>
            {description ? (
              <p className="mt-0.5 max-w-xl text-sm text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
        </div>
        {actions}
      </header>
      {layout === "row" ? <div className="min-w-0">{children}</div> : children}
    </section>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-border bg-card/40 px-6 py-10 text-center",
        className,
      )}
    >
      {icon ? (
        <span className="mb-1 flex size-12 items-center justify-center rounded-2xl bg-accent text-accent-foreground">
          {icon}
        </span>
      ) : null}
      <h3 className="text-sm font-semibold">{title}</h3>
      {description ? (
        <p className="max-w-sm text-sm text-muted-foreground">{description}</p>
      ) : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
