import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { api, PortalsResponse, runScanStream } from "../api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

type Receipt = Record<string, unknown> | null;

export function ScanPage({
  onGoInbox,
}: {
  onGoInbox?: () => void;
} = {}) {
  const [portals, setPortals] = useState<PortalsResponse | null>(null);
  const [dryRun, setDryRun] = useState(false);
  const [verify, setVerify] = useState(false);
  const [company, setCompany] = useState("");
  const [since, setSince] = useState("");
  const [postedAfter, setPostedAfter] = useState("");
  const [postedBefore, setPostedBefore] = useState("");
  const [headedFallback, setHeadedFallback] = useState(false);
  const [throttle, setThrottle] = useState(false);
  const [throttleMs, setThrottleMs] = useState("");
  const [includeBlacklisted, setIncludeBlacklisted] = useState(false);
  const [rediscover404, setRediscover404] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<{ stream: string; line: string }[]>([]);
  const [receipt, setReceipt] = useState<Receipt>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, unknown>[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const logEndRef = useRef<HTMLDivElement | null>(null);

  async function refreshMeta() {
    const [p, h] = await Promise.all([api.portals(), api.scanHistory(8)]);
    setPortals(p);
    setHistory(h.runs || []);
  }

  useEffect(() => {
    refreshMeta().catch((e) => setError(e.message));
  }, []);

  const companyOptions = useMemo(() => {
    if (!portals) return [];
    const names = [
      ...portals.tracked_companies.map((c) => c.name),
      ...portals.job_boards.map((c) => c.name),
    ];
    return [...new Set(names.filter(Boolean))].sort((a, b) =>
      a.localeCompare(b),
    );
  }, [portals]);

  const enabledCount = portals?.counts
    ? portals.counts.tracked_companies.enabled +
      portals.counts.job_boards.enabled
    : null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setRunning(true);
    setError(null);
    setReceipt(null);
    setLogs([]);
    const ac = new AbortController();
    abortRef.current = ac;
    try {
      await runScanStream(
        {
          dryRun,
          verify,
          company: company.trim() || undefined,
          since: since.trim() || undefined,
          postedAfter: postedAfter || undefined,
          postedBefore: postedBefore || undefined,
          headedFallback: verify && headedFallback,
          throttle:
            verify && throttle
              ? throttleMs.trim()
                ? Number(throttleMs)
                : true
              : undefined,
          includeBlacklisted,
          rediscover404: verify && rediscover404,
          quiet,
        },
        (ev) => {
          if (ev.type === "log") {
            setLogs((prev) => {
              const next = [...prev, { stream: ev.stream, line: ev.line }];
              return next.length > 2000 ? next.slice(-2000) : next;
            });
            requestAnimationFrame(() =>
              logEndRef.current?.scrollIntoView({ block: "end" }),
            );
          }
          if (ev.type === "done") {
            setReceipt(ev.receipt);
            if (ev.exitCode !== 0) {
              setError(`Scan exited with code ${ev.exitCode}`);
            }
            refreshMeta().catch(() => {});
          }
          if (ev.type === "error") setError(ev.message);
        },
        ac.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }

  function stop() {
    abortRef.current?.abort();
  }

  const receiptBits = receipt
    ? [
        ["Scanned", receipt.scanned],
        ["Found", receipt.found],
        ["Filtered", receipt.filtered],
        ["Duplicates", receipt.duplicates],
        ["Added", receipt.added],
      ]
        .filter(([, v]) => v != null)
        .map(([label, value]) => `${label} ${value}`)
        .join(" · ")
    : "";

  return (
    <>
      <PageHeader
        title="Scan"
        description={
          enabledCount != null
            ? `Run against ${enabledCount} enabled portal${enabledCount === 1 ? "" : "s"}.`
            : "Run against enabled portals and write matches to the inbox."
        }
      />
      <ErrorBanner message={error} />

      <form onSubmit={onSubmit} className="mb-6 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="company">Company / board filter</Label>
            <Input
              id="company"
              list="portal-names"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Optional — leave empty for all enabled"
            />
            <datalist id="portal-names">
              {companyOptions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="since">Since (days)</Label>
            <Input
              id="since"
              type="number"
              min={1}
              value={since}
              onChange={(e) => setSince(e.target.value)}
              placeholder="e.g. 14"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="dryRun">Write mode</Label>
            <select
              id="dryRun"
              value={dryRun ? "1" : "0"}
              onChange={(e) => setDryRun(e.target.value === "1")}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
            >
              <option value="0">Write to inbox</option>
              <option value="1">Dry run</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="verify">Verify liveness</Label>
            <select
              id="verify"
              value={verify ? "1" : "0"}
              onChange={(e) => setVerify(e.target.value === "1")}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm dark:bg-input/30"
            >
              <option value="0">Off</option>
              <option value="1">On</option>
            </select>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setShowAdvanced((v) => !v)}
        >
          {showAdvanced ? "Hide advanced" : "Show advanced"}
        </Button>

        {showAdvanced ? (
          <div className="grid gap-3 rounded-xl border border-border p-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="postedAfter">Posted after</Label>
              <Input
                id="postedAfter"
                type="date"
                value={postedAfter}
                onChange={(e) => setPostedAfter(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="postedBefore">Posted before</Label>
              <Input
                id="postedBefore"
                type="date"
                value={postedBefore}
                onChange={(e) => setPostedBefore(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox
                checked={includeBlacklisted}
                onCheckedChange={(v) => setIncludeBlacklisted(v === true)}
              />
              Include blacklisted
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox
                checked={quiet}
                onCheckedChange={(v) => setQuiet(v === true)}
              />
              Quiet
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox
                checked={headedFallback}
                disabled={!verify}
                onCheckedChange={(v) => setHeadedFallback(v === true)}
              />
              Headed browser fallback
            </label>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={throttle}
                disabled={!verify}
                onCheckedChange={(v) => setThrottle(v === true)}
              />
              Throttle verify
            </label>
            <div className="space-y-1.5">
              <Label htmlFor="throttleMs">Throttle ms</Label>
              <Input
                id="throttleMs"
                type="number"
                min={0}
                disabled={!verify || !throttle}
                value={throttleMs}
                onChange={(e) => setThrottleMs(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <Checkbox
                checked={rediscover404}
                disabled={!verify}
                onCheckedChange={(v) => setRediscover404(v === true)}
              />
              Rediscover 404/410 URLs
            </label>
          </div>
        ) : null}

        <div className="flex items-center gap-2">
          {running ? (
            <Button type="button" variant="destructive" size="sm" onClick={stop}>
              Stop
            </Button>
          ) : null}
          <Button type="submit" size="sm" disabled={running}>
            {running ? "Scanning…" : "Start scan"}
          </Button>
        </div>
      </form>

      {receiptBits ? (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm">
          <p className="text-muted-foreground">
            <span className="text-foreground">Receipt</span> · {receiptBits}
          </p>
          {!dryRun && onGoInbox ? (
            <Button type="button" variant="ghost" size="xs" onClick={onGoInbox}>
              Open inbox
            </Button>
          ) : null}
        </div>
      ) : null}

      {history.length > 0 ? (
        <section className="mb-6 space-y-2">
          <h2 className="text-sm font-medium">Recent runs</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border">
            {history.map((run, i) => (
              <li
                key={i}
                className="truncate px-3 py-2 font-mono text-[11px] text-muted-foreground"
              >
                {String(run.raw || JSON.stringify(run))}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium">Live log</h2>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setLogs([])}
            disabled={running || logs.length === 0}
          >
            Clear
          </Button>
        </div>
        <ScrollArea className="h-72 rounded-xl border border-border bg-card/40">
          <div className="space-y-0.5 p-3 font-mono text-[11px] leading-relaxed">
            {logs.length === 0 ? (
              <p className="text-muted-foreground">Scan output will stream here.</p>
            ) : (
              logs.map((row, i) => (
                <div
                  key={i}
                  className={cn(
                    "whitespace-pre-wrap break-all",
                    row.stream === "stderr" && "text-destructive",
                  )}
                >
                  {row.line}
                </div>
              ))
            )}
            <div ref={logEndRef} />
          </div>
        </ScrollArea>
      </section>
    </>
  );
}
