import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DEPTH_MAX,
  DEPTH_MIN,
  SCAN_TYPE_OPTIONS,
  SINCE_MAX_DAYS,
  type ScanParamsState,
} from "@/lib/scan-params";
import { cn } from "@/lib/utils";

function SliderField({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id}>{label}</Label>
        <span className="font-mono text-xs text-muted-foreground">
          {value}
          {suffix ? ` ${suffix}` : ""}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-muted accent-foreground"
      />
      <div className="flex justify-between text-[11px] text-muted-foreground">
        <span>
          {min}
          {suffix ? ` ${suffix}` : ""}
        </span>
        <span>
          {max}
          {suffix ? ` ${suffix}` : ""}
        </span>
      </div>
    </div>
  );
}

export function ScanParamsFields({
  value,
  onChange,
  idPrefix = "scan",
}: {
  value: ScanParamsState;
  onChange: (next: ScanParamsState) => void;
  idPrefix?: string;
}) {
  const isAtsFull = value.scanType === "ats-full";
  const isPortals = value.scanType === "portals";

  function patch(partial: Partial<ScanParamsState>) {
    onChange({ ...value, ...partial });
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-type`}>Scan type</Label>
        <select
          id={`${idPrefix}-type`}
          value={value.scanType}
          onChange={(e) => patch({ scanType: e.target.value })}
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
        >
          {SCAN_TYPE_OPTIONS.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <SliderField
        id={`${idPrefix}-since`}
        label="Days since"
        value={value.sinceDays}
        min={1}
        max={SINCE_MAX_DAYS}
        suffix="days"
        onChange={(sinceDays) => patch({ sinceDays })}
      />

      <SliderField
        id={`${idPrefix}-depth`}
        label="Scan depth"
        value={value.scanDepth}
        min={DEPTH_MIN}
        max={DEPTH_MAX}
        step={10}
        suffix="companies"
        onChange={(scanDepth) => patch({ scanDepth, shuffle: true })}
      />

      <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
        <div>
          <Label htmlFor={`${idPrefix}-liveness`}>Liveness</Label>
          <p className="text-[11px] text-muted-foreground">
            {isAtsFull
              ? "Verify matches with Obscura"
              : isPortals
                ? "Verify postings with Playwright"
                : "Available for portals and reverse ATS"}
          </p>
        </div>
        <Switch
          id={`${idPrefix}-liveness`}
          checked={value.liveness}
          onCheckedChange={(liveness) => patch({ liveness })}
          disabled={!isAtsFull && !isPortals}
        />
      </div>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
        <div>
          <Label htmlFor={`${idPrefix}-shuffle`}>Shuffle</Label>
          <p className="text-[11px] text-muted-foreground">
            Sample under scan depth
          </p>
        </div>
        <Switch
          id={`${idPrefix}-shuffle`}
          checked={value.shuffle}
          onCheckedChange={(shuffle) => patch({ shuffle })}
          disabled={!isAtsFull}
        />
      </div>

      <div
        className={cn(
          "space-y-2 rounded-lg border border-border px-3 py-2",
          !isAtsFull && "opacity-60",
        )}
      >
        <div>
          <p className="text-sm font-medium">VC seeds</p>
          <p className="text-[11px] text-muted-foreground">
            Seed reverse ATS discovery lists
          </p>
        </div>
        <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2">
            <Checkbox
              checked={value.seedYc}
              disabled={!isAtsFull}
              onCheckedChange={(v) => patch({ seedYc: v === true })}
            />
            YC
          </label>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={value.seedA16z}
              disabled={!isAtsFull}
              onCheckedChange={(v) => patch({ seedA16z: v === true })}
            />
            a16z
          </label>
        </div>
      </div>
    </div>
  );
}
