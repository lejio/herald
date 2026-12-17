import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import {
  api,
  type ActivityEntry,
  type ActivityKind,
  type RunningActivity,
} from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Segmented } from "@/components/ui/segmented";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;
const RUNNING_POLL_MS = 2000;

const FILTERS: { id: string; label: string; kinds?: ActivityKind[] }[] = [
  { id: "all", label: "All" },
  { id: "verify", label: "Verification", kinds: ["verify_run", "job_expired"] },
  {
    id: "pipeline",
    label: "Pipeline",
    kinds: ["triage_run", "auto_filter_run", "evaluate_run"],
  },
  {
    id: "jobs",
    label: "Job changes",
    kinds: ["job_status", "job_removed", "bulk_status"],
  },
  { id: "scans", label: "Scans", kinds: ["scan_completed"] },
];

const KIND_LABELS: Record<ActivityKind, string> = {
  verify_run: "Verify",
  job_expired: "Expired",
  job_status: "Status",
  job_removed: "Removed",
  scan_completed: "Scan",
  triage_run: "Auto-filter",
  auto_filter_run: "Auto-filter",
  evaluate_run: "Evaluate",
  bulk_status: "Bulk",
};

const KIND_STYLES: Record<ActivityKind, string> = {
  verify_run: "text-sky-500",
  job_expired: "text-amber-500",
  job_status: "text-foreground/80",
  job_removed: "text-destructive",
  scan_completed: "text-emerald-500",
  triage_run: "text-violet-500",
  auto_filter_run: "text-violet-500",
  evaluate_run: "text-indigo-500",
  bulk_status: "text-foreground/80",
};

function dayKey(ts: string): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(ts: string): string {
  const d = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(ts) === dayKey(today.toISOString())) return "Today";
  if (dayKey(ts) === dayKey(yesterday.toISOString())) return "Yesterday";
  return d.toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: d.getFullYear() === today.getFullYear() ? undefined : "numeric",
  });
}

function timeLabel(ts: string): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export function ActivityPage({ refreshSignal }: { refreshSignal?: number }) {
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [nextBefore, setNextBefore] = useState<number | null>(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState<RunningActivity[]>([]);
  const requestId = useRef(0);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(t);
  }, [query]);

  const load = useCallback(
    async (before?: number) => {
      const id = ++requestId.current;
      setLoading(true);
      setError(null);
      try {
        const kinds = FILTERS.find((f) => f.id === filter)?.kinds;
        const res = await api.activity({
          kind: kinds?.join(","),
          q: debouncedQuery || undefined,
          before,
          limit: PAGE_SIZE,
        });
        if (id !== requestId.current) return;
        setEntries((prev) => (before ? [...prev, ...res.entries] : res.entries));
        setNextBefore(res.nextBefore);
      } catch (err) {
        if (id === requestId.current) {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [filter, debouncedQuery],
  );

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  // Poll in-flight activities; when one finishes, reload so its log entry
  // appears in the list.
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let cancelled = false;
    let prevIds = new Set<string>();
    const poll = async () => {
      try {
        const res = await api.activityRunning();
        if (cancelled) return;
        const next = res?.running ?? [];
        const ids = new Set(next.map((r) => r.id));
        const finished = [...prevIds].some((id) => !ids.has(id));
        prevIds = ids;
        setRunning(next);
        if (finished) void loadRef.current();
      } catch {
        /* best effort; the main list surfaces connection errors */
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), RUNNING_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const visibleRunning = useMemo(() => {
    const kinds = FILTERS.find((f) => f.id === filter)?.kinds;
    const q = debouncedQuery.toLowerCase();
    return running.filter(
      (r) =>
        (!kinds || kinds.includes(r.kind)) &&
        (!q || r.title.toLowerCase().includes(q)),
    );
  }, [running, filter, debouncedQuery]);

  const groups = useMemo(() => {
    const out: { key: string; label: string; items: ActivityEntry[] }[] = [];
    for (const entry of entries) {
      const key = dayKey(entry.ts);
      const last = out[out.length - 1];
      if (last && last.key === key) last.items.push(entry);
      else out.push({ key, label: dayLabel(entry.ts), items: [entry] });
    }
    return out;
  }, [entries]);

  return (
    <>
      <PageHeader
        title="Activity"
        description="What happened and when — verifications, auto-filter, evaluations, status changes, and scans"
        actions={
          <>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search…"
              className="h-7 w-48 text-xs"
              aria-label="Search activity"
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={loading}
              onClick={() => void load()}
            >
              <RefreshCw className={cn(loading && "animate-spin")} />
              Refresh
            </Button>
          </>
        }
      />
      <Segmented
        className="mb-4"
        size="sm"
        ariaLabel="Activity filter"
        value={filter}
        onChange={setFilter}
        items={FILTERS.map((f) => ({ id: f.id, label: f.label }))}
      />
      <ErrorBanner message={error} />

      {visibleRunning.length > 0 ? (
        <section
          aria-label="Running now"
          className="console-panel mb-3 divide-y divide-border overflow-hidden"
        >
          <h2 className="bg-muted/30 px-3 py-1 text-[11px] font-medium text-muted-foreground">
            Running now
          </h2>
          {visibleRunning.map((r) => (
            <RunningRow key={r.id} item={r} />
          ))}
        </section>
      ) : null}

      {groups.length === 0 && visibleRunning.length > 0 ? null : groups.length === 0 &&
        !loading ? (
        <div className="console-panel px-4 py-10 text-center text-sm text-muted-foreground">
          No activity yet. Verify your inbox or run a scan and it will show up
          here.
        </div>
      ) : (
        <div className="console-panel overflow-hidden">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="w-20 px-3 py-1.5 font-medium">Time</th>
                <th className="w-24 px-3 py-1.5 font-medium">Event</th>
                <th className="w-[34%] px-3 py-1.5 font-medium">Job</th>
                <th className="px-3 py-1.5 font-medium">Details</th>
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.key} className="divide-y divide-border">
                <tr className="bg-muted/30">
                  <th
                    colSpan={4}
                    className="px-3 py-1 text-[11px] font-medium text-muted-foreground"
                  >
                    {group.label}
                  </th>
                </tr>
                {group.items.map((e) => (
                  <tr key={e.id} className="align-top">
                    <td
                      className="px-3 py-1.5 font-mono text-[11px] tabular-nums text-muted-foreground"
                      title={new Date(e.ts).toLocaleString()}
                    >
                      {timeLabel(e.ts)}
                    </td>
                    <td className="px-3 py-1.5">
                      <span
                        className={cn(
                          "rounded border border-border px-1 font-mono text-[10px]",
                          KIND_STYLES[e.kind] ?? "text-foreground/80",
                        )}
                      >
                        {KIND_LABELS[e.kind] ?? e.kind}
                      </span>
                    </td>
                    <td className="truncate px-3 py-1.5">
                      {e.url || e.company || e.title ? (
                        <>
                          {e.url ? (
                            <a
                              href={e.url}
                              target="_blank"
                              rel="noreferrer"
                              className="hover:underline"
                            >
                              <JobLabel entry={e} />
                            </a>
                          ) : (
                            <JobLabel entry={e} />
                          )}
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-muted-foreground">
                      {e.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}

      {nextBefore ? (
        <div className="mt-3 flex justify-center">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={() => void load(nextBefore)}
          >
            Load more
          </Button>
        </div>
      ) : null}
    </>
  );
}

function RunningRow({ item }: { item: RunningActivity }) {
  const { progress } = item;
  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : null;
  return (
    <div className="px-3 py-2 text-xs" data-testid={`running-${item.id}`}>
      <div className="flex items-center gap-2">
        <Loader2 className="size-3.5 shrink-0 animate-spin text-sky-500" />
        <span className="font-medium">{item.title}</span>
        <span
          className="ml-auto font-mono text-[11px] tabular-nums text-muted-foreground"
          title={new Date(item.startedAt).toLocaleString()}
        >
          started {timeLabel(item.startedAt)}
        </span>
      </div>
      {progress ? (
        <div className="mt-1.5 flex items-center gap-2">
          <div
            role="progressbar"
            aria-label={`${item.title} progress`}
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            className="h-1.5 w-40 overflow-hidden rounded bg-muted"
          >
            <div
              className="h-full bg-sky-500 transition-[width]"
              style={{ width: `${pct ?? 0}%` }}
            />
          </div>
          <span className="font-mono text-[11px] tabular-nums">
            {progress.done}/{progress.total}
          </span>
        </div>
      ) : null}
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
        {item.stats.map((s) => (
          <span key={s.label}>
            <span className="font-mono tabular-nums text-foreground/80">
              {s.value}
            </span>{" "}
            {s.label}
          </span>
        ))}
      </div>
      {item.current ? (
        <div className="mt-1 truncate text-muted-foreground" title={item.current}>
          {item.current}
        </div>
      ) : null}
    </div>
  );
}

function JobLabel({ entry }: { entry: ActivityEntry }) {
  return (
    <>
      <span className="font-medium">{entry.title || "Job"}</span>
      {entry.company ? (
        <span className="text-muted-foreground"> · {entry.company}</span>
      ) : null}
    </>
  );
}
