import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { TrackingFieldValues } from "@/lib/company";

/**
 * The three application-limit inputs. Shared by the global tracking
 * preference (Settings) and the per-company override (company settings).
 */
export function TrackingFields({
  idPrefix,
  values,
  onChange,
  disabled,
}: {
  idPrefix: string;
  values: TrackingFieldValues;
  onChange: (next: TrackingFieldValues) => void;
  disabled?: boolean;
}) {
  const set = (key: keyof TrackingFieldValues) => (value: string) =>
    onChange({ ...values, [key]: value });

  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Field
        id={`${idPrefix}-lifetime`}
        label="Lifetime cap"
        hint="Applications ever"
        value={values.lifetimeLimit}
        onChange={set("lifetimeLimit")}
        disabled={disabled}
        min={1}
        max={100}
      />
      <Field
        id={`${idPrefix}-period`}
        label="Period cap"
        hint="Optional"
        placeholder="No cap"
        value={values.periodLimit}
        onChange={set("periodLimit")}
        disabled={disabled}
        min={1}
        max={100}
      />
      <Field
        id={`${idPrefix}-days`}
        label="Period length"
        hint="Days"
        value={values.periodDays}
        onChange={set("periodDays")}
        disabled={disabled || values.periodLimit.trim() === ""}
        min={1}
        max={365}
      />
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  value,
  onChange,
  disabled,
  placeholder,
  min,
  max,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  min: number;
  max: number;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
      />
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}
