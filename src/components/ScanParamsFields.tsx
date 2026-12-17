import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  DEPTH_MAX,
  DEPTH_MIN,
  FREEHIRE_OFFSET_MAX,
  FREEHIRE_ORDER_OPTIONS,
  FREEHIRE_Q_FIELDS_OPTIONS,
  FREEHIRE_SORT_OPTIONS,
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
  const isFreehire = value.scanType === "freehire";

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
          onChange={(e) => {
            const scanType = e.target.value;
            patch({
              scanType,
              ...(scanType === "freehire" && value.scanDepth > 100
                ? { scanDepth: 50 }
                : {}),
            });
          }}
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
        label={isFreehire ? "Posted within" : "Days since"}
        value={value.sinceDays}
        min={1}
        max={SINCE_MAX_DAYS}
        suffix="days"
        onChange={(sinceDays) => patch({ sinceDays })}
      />

      <SliderField
        id={`${idPrefix}-depth`}
        label={isFreehire ? "Result limit" : "Scan depth"}
        value={isFreehire ? Math.min(100, value.scanDepth) : value.scanDepth}
        min={isFreehire ? 10 : DEPTH_MIN}
        max={isFreehire ? 100 : DEPTH_MAX}
        step={isFreehire ? 5 : 10}
        suffix={isFreehire ? "jobs" : "companies"}
        onChange={(scanDepth) =>
          patch({ scanDepth, shuffle: isAtsFull ? true : value.shuffle })
        }
      />

      {isFreehire ? (
        <div className="space-y-3 rounded-lg border border-border px-3 py-3">
          <p className="text-sm font-medium">freehire filters</p>
          <p className="text-[11px] text-muted-foreground">
            Uses the freehire deduped catalogue. Comma-separated values match any
            of them. Defaults also live in Settings under freehire.
          </p>
          <div className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-fh-q`}>Query</Label>
            <Input
              id={`${idPrefix}-fh-q`}
              value={value.freehireQ}
              onChange={(e) => patch({ freehireQ: e.target.value })}
              placeholder="e.g. software engineer"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-q-fields`}>Search in</Label>
              <select
                id={`${idPrefix}-fh-q-fields`}
                value={value.freehireQFields}
                onChange={(e) => patch({ freehireQFields: e.target.value })}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
              >
                {FREEHIRE_Q_FIELDS_OPTIONS.map((opt) => (
                  <option key={opt.id || "all"} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-category`}>Category</Label>
              <Input
                id={`${idPrefix}-fh-category`}
                value={value.freehireCategory}
                onChange={(e) => patch({ freehireCategory: e.target.value })}
                placeholder="software_engineering,backend,frontend,fullstack"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-skills`}>Skills</Label>
              <Input
                id={`${idPrefix}-fh-skills`}
                value={value.freehireSkills}
                onChange={(e) => patch({ freehireSkills: e.target.value })}
                placeholder="go,typescript"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-employment`}>Employment type</Label>
              <Input
                id={`${idPrefix}-fh-employment`}
                value={value.freehireEmploymentType}
                onChange={(e) =>
                  patch({ freehireEmploymentType: e.target.value })
                }
                placeholder="full_time"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-countries`}>Countries</Label>
              <Input
                id={`${idPrefix}-fh-countries`}
                value={value.freehireCountries}
                onChange={(e) => patch({ freehireCountries: e.target.value })}
                placeholder="US,DE"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-regions`}>Regions</Label>
              <Input
                id={`${idPrefix}-fh-regions`}
                value={value.freehireRegions}
                onChange={(e) => patch({ freehireRegions: e.target.value })}
                placeholder="north_america,eu"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-cities`}>Cities</Label>
              <Input
                id={`${idPrefix}-fh-cities`}
                value={value.freehireCities}
                onChange={(e) => patch({ freehireCities: e.target.value })}
                placeholder="Berlin,Toronto"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-mode`}>Work mode</Label>
              <Input
                id={`${idPrefix}-fh-mode`}
                value={value.freehireWorkMode}
                onChange={(e) => patch({ freehireWorkMode: e.target.value })}
                placeholder="remote"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-seniority`}>Seniority</Label>
              <Input
                id={`${idPrefix}-fh-seniority`}
                value={value.freehireSeniority}
                onChange={(e) => patch({ freehireSeniority: e.target.value })}
                placeholder="senior"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-salary-min`}>Min salary</Label>
              <Input
                id={`${idPrefix}-fh-salary-min`}
                type="number"
                min={0}
                value={value.freehireSalaryMin}
                onChange={(e) => patch({ freehireSalaryMin: e.target.value })}
                placeholder="85000"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-salary-max`}>Max salary</Label>
              <Input
                id={`${idPrefix}-fh-salary-max`}
                type="number"
                min={0}
                value={value.freehireSalaryMax}
                onChange={(e) => patch({ freehireSalaryMax: e.target.value })}
                placeholder="300000"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-salary-currency`}>Currency</Label>
              <select
                id={`${idPrefix}-fh-salary-currency`}
                value={value.freehireSalaryCurrency}
                onChange={(e) =>
                  patch({ freehireSalaryCurrency: e.target.value })
                }
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
              >
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
                <option value="RUB">RUB</option>
              </select>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Salary bounds apply only when a job lists pay. Jobs with no listed
            salary are kept.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-sort`}>Rank by</Label>
              <select
                id={`${idPrefix}-fh-sort`}
                value={value.freehireSort}
                onChange={(e) => patch({ freehireSort: e.target.value })}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
              >
                {FREEHIRE_SORT_OPTIONS.map((opt) => (
                  <option key={opt.id || "default"} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-order`}>Order</Label>
              <select
                id={`${idPrefix}-fh-order`}
                value={value.freehireOrder}
                onChange={(e) => patch({ freehireOrder: e.target.value })}
                disabled={!value.freehireSort}
                className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30 disabled:opacity-50"
              >
                {FREEHIRE_ORDER_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={`${idPrefix}-fh-offset`}>Skip first</Label>
              <Input
                id={`${idPrefix}-fh-offset`}
                type="number"
                min={0}
                max={FREEHIRE_OFFSET_MAX}
                value={value.freehireOffset}
                onChange={(e) =>
                  patch({
                    freehireOffset: Math.min(
                      FREEHIRE_OFFSET_MAX,
                      Math.max(0, Math.floor(Number(e.target.value) || 0)),
                    ),
                  })
                }
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
            <div>
              <Label htmlFor={`${idPrefix}-fh-hide-seen`}>Hide seen jobs</Label>
              <p className="text-[11px] text-muted-foreground">
                Skip jobs this freehire account already viewed. After a pull,
                Herald marks the fetched jobs viewed so the next run can return
                a new page. Needs an API key.
              </p>
            </div>
            <Switch
              id={`${idPrefix}-fh-hide-seen`}
              checked={value.freehireHideSeen}
              onCheckedChange={(freehireHideSeen) =>
                patch({ freehireHideSeen })
              }
            />
          </div>
        </div>
      ) : null}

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
