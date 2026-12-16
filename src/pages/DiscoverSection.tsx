import { useEffect, useRef, useState } from "react";
import {
  api,
  runScanStream,
  type ScanFoundOffer,
  type ScanRequest,
  type ScanSession,
} from "../api";
import { Segmented } from "@/components/ui/segmented";
import type { DiscoverSub } from "@/lib/routing";
import { ScanPage } from "./ScanPage";
import { ScanDetailPage } from "./ScanDetailPage";
import { SchedulePage } from "./SchedulePage";
import { ActivityPage } from "./ActivityPage";
import { PreferencesPage } from "./PreferencesPage";

type LogRow = { stream: string; line: string };

function mergeOffers(
  prev: ScanFoundOffer[],
  next: ScanFoundOffer | ScanFoundOffer[] | null | undefined,
): ScanFoundOffer[] {
  if (!next) return prev;
  const incoming = Array.isArray(next) ? next : [next];
  if (!incoming.length) return prev;
  const byUrl = new Map(prev.map((o) => [o.url, o]));
  for (const offer of incoming) {
    if (!offer?.url) continue;
    const existing = byUrl.get(offer.url);
    byUrl.set(offer.url, existing ? { ...existing, ...offer } : offer);
  }
  return [...byUrl.values()];
}

function applySession(
  session: ScanSession | null | undefined,
  setters: {
    setRunning: (v: boolean) => void;
    setLogs: (v: LogRow[]) => void;
    setReceipt: (v: Record<string, unknown> | null) => void;
    setLiveError: (v: string | null) => void;
    setScanType: (v: string | null) => void;
    setOffers: (v: ScanFoundOffer[]) => void;
  },
) {
  if (!session) return;
  setters.setRunning(Boolean(session.running));
  setters.setLogs(session.logs || []);
  setters.setReceipt(session.receipt || null);
  setters.setLiveError(session.error || null);
  setters.setScanType(session.scanType || null);
  if (Array.isArray(session.offers)) {
    setters.setOffers(session.offers);
  }
}

export function DiscoverSection({
  sub,
  runId,
  onSubChange,
  onOpenRun,
  onGoJobs,
  onInboxCountChange,
  openScanSignal,
  refreshSignal,
}: {
  sub: DiscoverSub | "run";
  runId?: string;
  onSubChange: (sub: DiscoverSub) => void;
  onOpenRun: (runId: string) => void;
  onGoJobs: () => void;
  onInboxCountChange?: (count: number) => void;
  openScanSignal?: number;
  refreshSignal?: number;
}) {
  const [running, setRunning] = useState(false);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [receipt, setReceipt] = useState<Record<string, unknown> | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [scanType, setScanType] = useState<string | null>(null);
  const [offers, setOffers] = useState<ScanFoundOffer[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const streamingRef = useRef(false);

  function noteCounts(counts?: { inbox?: number } | null) {
    if (counts && typeof counts.inbox === "number") {
      onInboxCountChange?.(counts.inbox);
    }
  }

  // Recover live/completed session after remount (HMR, navigation, refresh).
  useEffect(() => {
    let cancelled = false;
    const setters = {
      setRunning,
      setLogs,
      setReceipt,
      setLiveError,
      setScanType,
      setOffers,
    };

    async function syncFromBridge() {
      if (streamingRef.current) return;
      try {
        const res = await api.scanActive();
        if (cancelled) return;
        applySession(res.session, setters);
        if (res.session?.running) {
          const jobs = await api.jobs("inbox").catch(() => null);
          if (!cancelled && jobs?.counts) noteCounts(jobs.counts);
        }
      } catch {
        /* bridge may be briefly unavailable */
      }
    }

    syncFromBridge();
    const id = window.setInterval(syncFromBridge, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  async function startScan(request: ScanRequest) {
    setRunning(true);
    setLiveError(null);
    setReceipt(null);
    setLogs([]);
    setOffers([]);
    setScanType(request.scanType || "portals");
    onOpenRun("active");
    const ac = new AbortController();
    abortRef.current = ac;
    streamingRef.current = true;
    let attachExisting = false;
    try {
      await runScanStream(
        request,
        (ev) => {
          if (ev.type === "log") {
            setLogs((prev) => {
              const next = [...prev, { stream: ev.stream, line: ev.line }];
              return next.length > 2000 ? next.slice(-2000) : next;
            });
          }
          if (ev.type === "offer") {
            if (ev.offers) setOffers(ev.offers);
            else if (ev.offer) {
              setOffers((prev) => mergeOffers(prev, ev.offer));
            }
            noteCounts(ev.counts);
          }
          if (ev.type === "done") {
            setReceipt(ev.receipt);
            if (ev.offers) setOffers(ev.offers);
            noteCounts(ev.counts);
            setRunning(false);
            if (ev.exitCode !== 0) {
              setLiveError(`Scan exited with code ${ev.exitCode}`);
            }
          }
          if (ev.type === "error") {
            if (/already running/i.test(ev.message)) {
              attachExisting = true;
            } else {
              setLiveError(ev.message);
              setRunning(false);
            }
          }
        },
        ac.signal,
      );
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        const message = err instanceof Error ? err.message : String(err);
        if (/already running/i.test(message)) attachExisting = true;
        else setLiveError(message);
      }
    } finally {
      streamingRef.current = false;
      abortRef.current = null;
      // Always rehydrate from bridge: covers remount/drop and "already running".
      try {
        const res = await api.scanActive();
        if (res.session) {
          applySession(res.session, {
            setRunning,
            setLogs,
            setReceipt,
            setLiveError,
            setScanType,
            setOffers,
          });
        } else if (!attachExisting) {
          setRunning(false);
        }
        const jobs = await api.jobs("inbox").catch(() => null);
        if (jobs?.counts) noteCounts(jobs.counts);
      } catch {
        if (!ac.signal.aborted) setRunning(false);
      }
    }
  }

  function stopScan() {
    abortRef.current?.abort();
    api.cancelScan().catch(() => {});
    setRunning(false);
  }

  const navActive: DiscoverSub = sub === "run" ? "scans" : sub;

  return (
    <>
      <div className="mb-5" data-tour="discover-tabs">
        <Segmented
          ariaLabel="Discover sections"
          value={navActive}
          onChange={onSubChange}
          items={[
            { id: "scans", label: "Scans" },
            { id: "schedules", label: "Schedules" },
            { id: "activity", label: "Activity" },
            { id: "preferences", label: "Job preferences" },
          ]}
        />
      </div>
      {sub === "scans" && (
        <ScanPage
          running={running}
          onStartScan={startScan}
          onOpenRun={onOpenRun}
          openScanSignal={openScanSignal}
          refreshSignal={refreshSignal}
        />
      )}
      {sub === "run" && (
        <ScanDetailPage
          runId={runId || "active"}
          running={running}
          logs={logs}
          offers={offers}
          receipt={receipt}
          liveError={liveError}
          scanType={scanType}
          onBack={() => onSubChange("scans")}
          onStop={stopScan}
          onGoInbox={onGoJobs}
          onOffersChange={setOffers}
          onInboxCountChange={onInboxCountChange}
        />
      )}
      {sub === "preferences" && <PreferencesPage />}
      {sub === "schedules" && <SchedulePage />}
      {sub === "activity" && <ActivityPage refreshSignal={refreshSignal} />}
    </>
  );
}
