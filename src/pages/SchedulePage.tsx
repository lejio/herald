import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  api,
  type ScanSchedule,
  type ScheduleIntervalUnit,
} from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { ScanParamsFields } from "@/components/ScanParamsFields";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  defaultScanParams,
  scanOptionsFromState,
  scanParamsFromOptions,
  scanTypeLabel,
  summarizeScanOptions,
  type ScanParamsState,
} from "@/lib/scan-params";
import { cn } from "@/lib/utils";

const WEEKDAY_LABELS = [
  { id: 0, label: "Sun" },
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
] as const;

function localTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function formatWhen(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatInterval(s: ScanSchedule) {
  const every = s.intervalEvery || s.cadenceHours || 1;
  const unit = s.intervalUnit || "hours";
  if (unit === "hours") return `every ${every}h`;
  if (unit === "days") {
    const time = s.preferredTime ? ` @ ${s.preferredTime}` : "";
    return `every ${every}d${time}`;
  }
  const days = (s.weekdays?.length ? s.weekdays : [1, 2, 3, 4, 5])
    .map((d) => WEEKDAY_LABELS.find((w) => w.id === d)?.label || String(d))
    .join("/");
  const time = s.preferredTime ? ` @ ${s.preferredTime}` : "";
  return `every ${every}w · ${days}${time}`;
}

type Draft = {
  id?: number;
  name: string;
  enabled: boolean;
  intervalUnit: ScheduleIntervalUnit;
  intervalEvery: string;
  preferredTime: string;
  weekdays: number[];
  timezone: string;
  params: ScanParamsState;
};

function blankDraft(): Draft {
  return {
    name: "",
    enabled: true,
    intervalUnit: "hours",
    intervalEvery: "24",
    preferredTime: "09:00",
    weekdays: [1, 2, 3, 4, 5],
    timezone: localTimezone(),
    params: defaultScanParams("portals"),
  };
}

function draftFromSchedule(s: ScanSchedule): Draft {
  return {
    id: s.id,
    name: s.name || "",
    enabled: s.enabled,
    intervalUnit: s.intervalUnit || "hours",
    intervalEvery: String(s.intervalEvery || s.cadenceHours || 24),
    preferredTime: s.preferredTime || "09:00",
    weekdays: s.weekdays?.length ? [...s.weekdays] : [1, 2, 3, 4, 5],
    timezone: s.timezone || localTimezone(),
    params: scanParamsFromOptions(s.scanType, s.options),
  };
}

export function SchedulePage() {
  const [schedules, setSchedules] = useState<ScanSchedule[]>([]);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => blankDraft());

  async function refresh() {
    const res = await api.schedules();
    setSchedules(res.schedules);
    setPaused(res.paused);
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
    const timer = window.setInterval(() => {
      api.schedules().then((res) => {
        setPaused(res.paused);
        if (res.paused) setDialogOpen(false);
      }).catch(() => {});
    }, 3000);
    return () => window.clearInterval(timer);
  }, []);

  const sorted = useMemo(
    () =>
      [...schedules].sort((a, b) => {
        if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
        return (a.nextRunAt || "").localeCompare(b.nextRunAt || "");
      }),
    [schedules],
  );

  function openCreate() {
    if (paused) return;
    setDraft(blankDraft());
    setDialogOpen(true);
  }

  function openEdit(s: ScanSchedule) {
    if (paused) return;
    setDraft(draftFromSchedule(s));
    setDialogOpen(true);
  }

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (paused) return;
    setBusy(true);
    setError(null);
    try {
      const every = Math.max(1, Number(draft.intervalEvery) || 1);
      await api.upsertSchedule({
        id: draft.id,
        name: draft.name.trim() || undefined,
        enabled: draft.enabled,
        intervalUnit: draft.intervalUnit,
        intervalEvery: every,
        preferredTime:
          draft.intervalUnit === "hours" ? null : draft.preferredTime || "09:00",
        weekdays: draft.intervalUnit === "weeks" ? draft.weekdays : undefined,
        timezone: draft.timezone,
        scanType: draft.params.scanType,
        options: scanOptionsFromState(draft.params),
      });
      setDialogOpen(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(schedule: ScanSchedule, enabled: boolean) {
    if (paused) return;
    setBusy(true);
    setError(null);
    try {
      await api.upsertSchedule({
        ...schedule,
        enabled,
        options: schedule.options || {},
      });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function togglePause() {
    setBusy(true);
    setError(null);
    try {
      const result = await api.setScheduledScansPaused(!paused);
      setPaused(result.paused);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    if (paused) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteSchedule(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function runOne(id: number) {
    if (paused) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.runSchedule(id);
      await refresh();
      if (res.skipped) {
        setError(res.reason || "Skipped — a scan is already running.");
      } else if (!res.ok) {
        setError(res.error || `Schedule run failed (exit ${res.exitCode ?? "?"})`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function runDue() {
    if (paused) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.runDueSchedules();
      await refresh();
      if (res.ran === 0) setError(paused ? "Scheduled scans are paused." : "No due schedules right now.");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function patchDraft(partial: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...partial }));
  }

  function toggleWeekday(day: number) {
    setDraft((d) => {
      const has = d.weekdays.includes(day);
      const weekdays = has
        ? d.weekdays.filter((x) => x !== day)
        : [...d.weekdays, day].sort((a, b) => a - b);
      return { ...d, weekdays: weekdays.length ? weekdays : [day] };
    });
  }

  return (
    <>
      <PageHeader
        title="Schedule"
        description="Timed scan runs with the same params as Scan now. Due jobs poll while the bridge is up."
        meta={
          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
            {schedules.length} schedule{schedules.length === 1 ? "" : "s"}
          </span>
        }
        actions={
          <div className="flex items-center gap-2">
            <Button type="button" size="sm" variant={paused ? "default" : "outline"} disabled={busy} onClick={togglePause}>
              {paused ? "Continue scans" : "Pause scans"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || paused}
              onClick={runDue}
            >
              Run due now
            </Button>
            <Button type="button" size="sm" disabled={busy || paused} onClick={openCreate}>
              New schedule
            </Button>
          </div>
        }
      />
      <ErrorBanner message={error} />

      {paused ? (
        <p className="mb-3 text-xs text-muted-foreground" role="status">
          Scheduled scans are paused. Continue scans to use the controls below.
        </p>
      ) : null}

      {sorted.length === 0 ? (
        <div className={cn("console-panel flex min-h-[280px] flex-col items-center justify-center gap-3 px-6 text-center", paused && "pointer-events-none select-none opacity-45")} aria-disabled={paused}>
          <p className="text-sm text-muted-foreground">
            No schedules yet. Create a timed run with full scan parameters.
          </p>
          <Button type="button" size="sm" disabled={busy || paused} onClick={openCreate}>
            New schedule
          </Button>
        </div>
      ) : (
        <div className={cn("console-panel overflow-x-auto transition-opacity", paused && "pointer-events-none select-none opacity-45")} aria-disabled={paused}>
          <table className="w-full min-w-[720px] table-fixed border-collapse text-xs">
            <colgroup>
              <col className="w-[18%]" />
              <col className="w-[14%]" />
              <col className="w-[16%]" />
              <col className="w-[18%]" />
              <col className="w-[12%]" />
              <col className="w-[10%]" />
              <col className="w-[12%]" />
            </colgroup>
            <thead className="border-b border-border bg-muted/40">
              <tr>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Name
                </th>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Cadence
                </th>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Params
                </th>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Next
                </th>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Last
                </th>
                <th className="px-2.5 py-1.5 text-left text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  On
                </th>
                <th className="px-2.5 py-1.5 text-right text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sorted.map((s) => (
                <tr
                  key={s.id}
                  className={cn(
                    "transition-colors",
                    !paused && "hover:bg-muted/30",
                    !s.enabled && "opacity-60",
                  )}
                >
                  <td className="overflow-hidden px-2.5 py-2">
                    <div className="truncate text-[13px] font-medium">
                      {s.name || scanTypeLabel(s.scanType)}
                    </div>
                    <div className="truncate text-[10px] text-muted-foreground">
                      {scanTypeLabel(s.scanType)}
                    </div>
                  </td>
                  <td className="overflow-hidden px-2.5 py-2 text-muted-foreground">
                    {formatInterval(s)}
                  </td>
                  <td className="overflow-hidden px-2.5 py-2 text-muted-foreground">
                    <span className="line-clamp-2">
                      {summarizeScanOptions(s.scanType, s.options)}
                    </span>
                  </td>
                  <td className="overflow-hidden px-2.5 py-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                    {formatWhen(s.nextRunAt)}
                  </td>
                  <td className="overflow-hidden px-2.5 py-2">
                    <div className="capitalize text-muted-foreground">
                      {s.lastStatus || "—"}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {formatWhen(s.lastRunAt)}
                    </div>
                  </td>
                  <td className="px-2.5 py-2">
                    <Switch
                      checked={s.enabled}
                      onCheckedChange={(v) => toggle(s, v)}
                      disabled={busy || paused}
                    />
                  </td>
                  <td className="px-2.5 py-2">
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busy || paused}
                        onClick={() => runOne(s.id)}
                      >
                        Run
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busy || paused}
                        onClick={() => openEdit(s)}
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busy || paused}
                        onClick={() => remove(s.id)}
                      >
                        Delete
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" showCloseButton>
          <DialogHeader>
            <DialogTitle>
              {draft.id ? "Edit schedule" : "New schedule"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={onSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sched-name">Name</Label>
              <Input
                id="sched-name"
                value={draft.name}
                onChange={(e) => patchDraft({ name: e.target.value })}
                placeholder="Daily portals"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sched-every">Every</Label>
                <Input
                  id="sched-every"
                  type="number"
                  min={1}
                  value={draft.intervalEvery}
                  onChange={(e) => patchDraft({ intervalEvery: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sched-unit">Unit</Label>
                <select
                  id="sched-unit"
                  value={draft.intervalUnit}
                  onChange={(e) =>
                    patchDraft({
                      intervalUnit: e.target.value as ScheduleIntervalUnit,
                    })
                  }
                  className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
                >
                  <option value="hours">Hours</option>
                  <option value="days">Days</option>
                  <option value="weeks">Weeks</option>
                </select>
              </div>
            </div>

            {draft.intervalUnit !== "hours" ? (
              <div className="space-y-1.5">
                <Label htmlFor="sched-time">Preferred time (local)</Label>
                <Input
                  id="sched-time"
                  type="time"
                  value={draft.preferredTime}
                  onChange={(e) => patchDraft({ preferredTime: e.target.value })}
                />
                <p className="text-[11px] text-muted-foreground">
                  Timezone: {draft.timezone}
                </p>
              </div>
            ) : null}

            {draft.intervalUnit === "weeks" ? (
              <div className="space-y-2">
                <Label>Weekdays</Label>
                <div className="flex flex-wrap gap-3 text-sm">
                  {WEEKDAY_LABELS.map((day) => (
                    <label key={day.id} className="flex items-center gap-2">
                      <Checkbox
                        checked={draft.weekdays.includes(day.id)}
                        onCheckedChange={() => toggleWeekday(day.id)}
                      />
                      {day.label}
                    </label>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
              <div>
                <Label htmlFor="sched-enabled">Enabled</Label>
                <p className="text-[11px] text-muted-foreground">
                  Include in due-run polling
                </p>
              </div>
              <Switch
                id="sched-enabled"
                checked={draft.enabled}
                onCheckedChange={(enabled) => patchDraft({ enabled })}
              />
            </div>

            <div className="border-t border-border pt-4">
              <p className="mb-3 text-sm font-medium">Scan parameters</p>
              <ScanParamsFields
                value={draft.params}
                onChange={(params) => patchDraft({ params })}
                idPrefix="sched-scan"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={busy}>
                {draft.id ? "Save schedule" : "Add schedule"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
