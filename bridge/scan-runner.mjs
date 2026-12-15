import { spawn } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  codeRoot,
  dataRoot,
  ensureDataLayout,
  scanRunsPath,
} from "./paths.mjs";
import {
  exportPortalsYaml,
  exportPipelineMarkdown,
  syncFromScannerFiles,
  listScanRuns,
  getScanRun,
  listInboxJobs,
  insertScanRun,
  updateScanRunPayload,
  scanRunExistsForTimestamp,
  ingestOfferToInbox,
  jobStatusCounts,
  logActivity,
} from "./db.mjs";
import { ensureCompanyForName } from "./companies.mjs";
import { filterLiveOffers } from "./obscura-liveness.mjs";
import { stopSession as stopObscuraSession } from "./obscura-browser.mjs";
import { offerToInboxJob, parseLiveOfferLine } from "./scan-offers.mjs";

/** @type {{ child?: import('node:child_process').ChildProcess, abort?: AbortController, startedAt: string, scanType: string } | null} */
let activeScan = null;

const MAX_SESSION_LOGS = 2000;

/**
 * Last/current scan session retained so the UI can recover logs after remount.
 * @type {{
 *   startedAt: string,
 *   scanType: string,
 *   logs: { stream: string, line: string }[],
 *   offers: {
 *     company: string,
 *     title: string,
 *     url: string,
 *     location?: string | null,
 *     postedAt?: string | null,
 *     source?: string,
 *     inInbox: boolean,
 *   }[],
 *   receipt: Record<string, unknown> | null,
 *   error: string | null,
 *   exitCode: number | null,
 *   persistedRunId?: number | null,
 * } | null}
 */
let scanSession = null;

/** @type {ReturnType<typeof setTimeout> | null} */
let pipelineExportTimer = null;

export const SCAN_TYPES = {
  portals: { script: "scan.mjs", label: "Portals" },
  "ats-full": { script: "scan-ats-full.mjs", label: "Reverse ATS" },
  hn: { script: "scan-hn.mjs", label: "Hacker News" },
  dayforce: { script: "scan-dayforce.mjs", label: "Dayforce" },
  freehire: { script: null, label: "freehire.me", inBridge: true },
};

const ATS_FULL_SEEDS = new Set(["yc", "a16z"]);

function beginScanSession(scanType) {
  scanSession = {
    startedAt: new Date().toISOString(),
    scanType,
    logs: [],
    offers: [],
    receipt: null,
    error: null,
    exitCode: null,
  };
  return scanSession;
}

function schedulePipelineExport() {
  if (pipelineExportTimer) return;
  pipelineExportTimer = setTimeout(() => {
    pipelineExportTimer = null;
    exportPipelineMarkdown().catch(() => {});
  }, 1200);
}

async function flushPipelineExport() {
  if (pipelineExportTimer) {
    clearTimeout(pipelineExportTimer);
    pipelineExportTimer = null;
  }
  await exportPipelineMarkdown();
}

/**
 * @param {NonNullable<ReturnType<typeof parseLiveOfferLine>>} offer
 * @param {{ commitToInbox: boolean }} opts
 */
function rememberOffer(offer, opts) {
  if (!scanSession) return null;
  const existing = scanSession.offers.find((o) => o.url === offer.url);
  if (existing) return { offer: existing, created: false, counts: null };

  const row = {
    company: offer.company,
    title: offer.title,
    url: offer.url,
    location: offer.location ?? null,
    postedAt: offer.postedAt ?? null,
    source: offer.source || "",
    inInbox: false,
  };

  let counts = null;
  if (opts.commitToInbox) {
    try {
      const result = ingestOfferToInbox(offerToInboxJob(offer));
      if (result) {
        row.inInbox = true;
        counts = result.counts;
        try {
          ensureCompanyForName(row.company);
        } catch {
          /* ignore */
        }
        schedulePipelineExport();
      }
    } catch (err) {
      console.warn(
        "[scan-runner] failed to ingest offer into inbox:",
        err?.message || err,
      );
    }
  }

  scanSession.offers.push(row);
  return { offer: row, created: true, counts };
}

/**
 * Mark session offers as in inbox after a bulk write (e.g. Obscura survivors).
 * @param {string[]} urls
 */
function markOffersInInbox(urls) {
  if (!scanSession || !urls?.length) return;
  const set = new Set(urls);
  for (const offer of scanSession.offers) {
    if (set.has(offer.url)) offer.inInbox = true;
  }
}

function appendSessionLog(stream, line) {
  if (!scanSession) return;
  scanSession.logs.push({ stream, line });
  if (scanSession.logs.length > MAX_SESSION_LOGS) {
    scanSession.logs = scanSession.logs.slice(-MAX_SESSION_LOGS);
  }
}

function finishScanSession({ receipt = null, error = null, exitCode = null } = {}) {
  if (!scanSession) return;
  if (receipt !== undefined) scanSession.receipt = receipt;
  if (error != null) scanSession.error = error;
  if (exitCode != null) scanSession.exitCode = exitCode;
}

function numOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Build a history payload from the in-memory session + scanner receipt.
 * Reverse ATS does not write data/scan-runs.tsv, so Herald owns this row.
 * @param {NonNullable<typeof scanSession>} session
 * @param {{ receipt?: Record<string, unknown> | null, exitCode?: number | null, timestampsBefore?: Set<string> }} [opts]
 */
function buildScanRunPayload(session, opts = {}) {
  const receipt = opts.receipt ?? session.receipt ?? {};
  const exitCode = opts.exitCode ?? session.exitCode;
  const status =
    exitCode == null
      ? "completed"
      : exitCode === 0
        ? "completed"
        : "failed";

  const companies = numOr(
    receipt.companiesScanned ?? receipt.scanned ?? receipt.companies,
    0,
  );
  const found = numOr(
    receipt.postingsKept ?? receipt.found ?? receipt.offers?.length,
    0,
  );
  const added = numOr(
    receipt.added ??
      receipt.new_added ??
      (receipt.saved ? receipt.postingsKept : 0),
    0,
  );
  const errors = numOr(
    receipt.unreachableBoards ?? receipt.errors ?? receipt.boardsFailed,
    0,
  );
  const boards = numOr(receipt.boards ?? receipt.companiesAvailable, 0);
  const dupes = numOr(receipt.duplicates ?? receipt.dupes, 0);

  return {
    timestamp: session.startedAt,
    status,
    scanType: session.scanType,
    companies,
    boards,
    found,
    new_added: added,
    added,
    dupes,
    errors,
    scanned: companies,
    exitCode: exitCode ?? null,
    error: session.error || null,
    receipt,
    logs: session.logs || [],
    source: "herald",
  };
}

/**
 * Persist the finished session into scan_runs.
 * If syncFromScannerFiles just imported a TSV row (portals), enrich that row
 * with logs/scanType instead of inserting a duplicate.
 * @param {NonNullable<typeof scanSession>} session
 * @param {{ receipt?: Record<string, unknown> | null, exitCode?: number | null, timestampsBefore?: Set<string> }} [opts]
 */
function persistFinishedScan(session, opts = {}) {
  if (session.persistedRunId) return session.persistedRunId;
  if (scanRunExistsForTimestamp(session.startedAt)) {
    const existing = listScanRuns({ limit: 50 }).find(
      (r) => r.timestamp === session.startedAt,
    );
    if (existing?.id != null) {
      session.persistedRunId = Number(existing.id);
      return session.persistedRunId;
    }
  }

  const payload = buildScanRunPayload(session, opts);
  const before = opts.timestampsBefore;
  if (before && before.size) {
    const imported = listScanRuns({ limit: 20 }).filter(
      (r) => r.timestamp && !before.has(String(r.timestamp)),
    );
    if (imported.length) {
      const target = imported[0];
      const updated = updateScanRunPayload(target.id, {
        scanType: session.scanType,
        logs: session.logs || [],
        receipt: payload.receipt,
        source: target.source || "scanner",
        projectXEnriched: true,
      });
      if (updated?.id != null) {
        session.persistedRunId = Number(updated.id);
        return session.persistedRunId;
      }
    }
  }

  const inserted = insertScanRun(payload);
  session.persistedRunId = inserted.id;
  return inserted.id;
}

/** If the last session finished but never landed in history, write it now. */
function persistSessionIfNeeded() {
  if (!scanSession) return;
  if (activeScan) return;
  if (scanSession.exitCode == null && !scanSession.receipt) return;
  if (scanSession.persistedRunId) return;
  try {
    persistFinishedScan(scanSession, {
      receipt: scanSession.receipt,
      exitCode: scanSession.exitCode,
    });
  } catch (err) {
    console.warn(
      "[scan-runner] failed to persist scan session:",
      err?.message || err,
    );
  }
}

export function getActiveScan() {
  if (!activeScan) return null;
  return {
    running: true,
    pid: activeScan.child?.pid ?? null,
    startedAt: activeScan.startedAt,
    scanType: activeScan.scanType,
  };
}

/** Test-only: pretend a scan is active without spawning. */
export function __setActiveScanForTests(value) {
  activeScan = value;
}

/** Current or most recent scan session (includes buffered logs). */
export function getScanSession() {
  if (!scanSession) return null;
  const offers = scanSession.offers || [];
  return {
    running: Boolean(activeScan),
    startedAt: scanSession.startedAt,
    scanType: scanSession.scanType,
    logs: scanSession.logs,
    offers,
    found: offers.length,
    added: offers.filter((o) => o.inInbox).length,
    receipt: scanSession.receipt,
    error: scanSession.error,
    exitCode: scanSession.exitCode,
  };
}

export function cancelActiveScan() {
  // Also tear down Obscura if a liveness pass is in flight after the scanner exits.
  stopObscuraSession().catch(() => {});
  if (activeScan?.abort) {
    try {
      activeScan.abort.abort();
    } catch {
      /* ignore */
    }
  }
  if (!activeScan?.child) {
    return { ok: true, message: "No scanner process; Obscura stop requested" };
  }
  try {
    activeScan.child.kill("SIGTERM");
    setTimeout(() => {
      try {
        activeScan?.child?.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    }, 2000);
    return { ok: true };
  } catch (err) {
    return { ok: false, message: err?.message || String(err) };
  }
}

function normalizeSeeds(seeds) {
  if (!Array.isArray(seeds)) return [];
  return [
    ...new Set(
      seeds
        .map((s) => String(s || "").trim().toLowerCase())
        .filter((s) => ATS_FULL_SEEDS.has(s)),
    ),
  ];
}

/**
 * Spawn a career-ops-ref scanner and stream stdout/stderr lines.
 * @param {{
 *   scanType?: string,
 *   dryRun?: boolean,
 *   company?: string,
 *   since?: number|string,
 *   limit?: number|string,
 *   shuffle?: boolean,
 *   seeds?: string[],
 *   liveness?: boolean,
 *   verify?: boolean,
 *   postedAfter?: string,
 *   postedBefore?: string,
 *   headedFallback?: boolean,
 *   throttle?: boolean|number|string,
 *   includeBlacklisted?: boolean,
 *   rediscover404?: boolean,
 *   quiet?: boolean,
 *   json?: boolean,
 *   onLine?: (stream: 'stdout' | 'stderr', line: string) => void,
 *   onOffer?: (payload: {
 *     offer: {
 *       company: string,
 *       title: string,
 *       url: string,
 *       location?: string | null,
 *       postedAt?: string | null,
 *       source?: string,
 *       inInbox: boolean,
 *     },
 *     counts?: Record<string, number> | null,
 *   }) => void,
 *   signal?: AbortSignal,
 * }} opts
 */
async function runFreehireScanInBridge(opts = {}) {
  const scanType = "freehire";
  const session = beginScanSession(scanType);
  const abort = new AbortController();
  const onOuterAbort = () => {
    try {
      abort.abort();
    } catch {
      /* ignore */
    }
  };
  opts.signal?.addEventListener("abort", onOuterAbort);
  activeScan = {
    startedAt: session.startedAt,
    scanType,
    abort,
  };

  const emitLine = (stream, line) => {
    appendSessionLog(stream, line);
    opts.onLine?.(stream, line);
  };

  try {
    const { runFreehireSource } = await import("./freehire-source.mjs");
    const result = await runFreehireSource({
      ...opts,
      signal: abort.signal,
      onLine: emitLine,
      onOffer: (payload) => {
        if (payload?.offer?.url) {
          rememberOffer(
            {
              kind: "offer",
              company: payload.offer.company,
              title: payload.offer.title,
              url: payload.offer.url,
              location: payload.offer.location,
              postedAt: payload.offer.postedAt,
              source: "freehire",
            },
            { commitToInbox: false },
          );
          markOffersInInbox([payload.offer.url]);
        }
        opts.onOffer?.(payload);
      },
    });

    await flushPipelineExport().catch(() => {});

    finishScanSession({
      receipt: result.receipt || null,
      exitCode: result.exitCode,
      error: null,
    });

    try {
      const runId = persistFinishedScan(session, {
        receipt: result.receipt || null,
        exitCode: result.exitCode,
      });
      emitLine("stderr", `[herald] Recorded scan run #${runId} in history`);
      const offers = scanSession?.offers || [];
      logActivity({
        kind: "scan_completed",
        message: `freehire scan finished: ${offers.length} found, ${offers.filter((o) => o.inInbox).length} new in inbox`,
        details: {
          runId,
          scanType,
          found: offers.length,
          added: offers.filter((o) => o.inInbox).length,
          exitCode: result.exitCode,
        },
      });
    } catch (err) {
      emitLine(
        "stderr",
        `[herald] failed to record scan history: ${err?.message || err}`,
      );
    }

    return result;
  } catch (err) {
    const message = err?.message || String(err);
    finishScanSession({ error: message, exitCode: 1 });
    try {
      persistFinishedScan(session, { exitCode: 1 });
    } catch {
      /* ignore */
    }
    throw err;
  } finally {
    opts.signal?.removeEventListener("abort", onOuterAbort);
    activeScan = null;
  }
}

export async function runScan(opts = {}) {
  if (activeScan) {
    throw new Error("A scan is already running");
  }

  await ensureDataLayout();
  await exportPortalsYaml();
  await exportPipelineMarkdown();

  const scanType = opts.scanType || "portals";
  const typeInfo = SCAN_TYPES[scanType];
  if (!typeInfo) {
    throw new Error(`Unknown scan type: ${scanType}`);
  }

  if (typeInfo.inBridge && scanType === "freehire") {
    return runFreehireScanInBridge(opts);
  }

  const code = codeRoot();
  const data = dataRoot();
  const script = join(code, typeInfo.script);
  const args = [script];

  const wantWrite = !opts.dryRun;
  const useObscuraLiveness = scanType === "ats-full" && Boolean(opts.liveness);
  // Liveness always dry-runs the scanner, then Herald writes survivors.
  const scannerDryRun = Boolean(opts.dryRun) || useObscuraLiveness;
  // Commit findings to inbox as they stream when the scanner itself will write.
  const commitOffersLive = wantWrite && !scannerDryRun;

  if (scannerDryRun) args.push("--dry-run");

  if (scanType === "portals") {
    if (opts.json !== false) args.push("--json");
    if (opts.company) args.push("--company", String(opts.company));
    if (opts.since != null && opts.since !== "") {
      args.push("--since", String(opts.since));
    }
    if (opts.verify) args.push("--verify");
    if (opts.postedAfter) args.push("--posted-after", String(opts.postedAfter));
    if (opts.postedBefore) {
      args.push("--posted-before", String(opts.postedBefore));
    }
    if (opts.headedFallback) args.push("--headed-fallback");
    if (opts.throttle === true) args.push("--throttle");
    else if (
      opts.throttle != null &&
      opts.throttle !== "" &&
      opts.throttle !== false
    ) {
      args.push(`--throttle=${opts.throttle}`);
    }
    if (opts.includeBlacklisted) args.push("--include-blacklisted");
    if (opts.rediscover404) args.push("--rediscover-404");
    if (opts.quiet) args.push("--quiet");
  }

  if (scanType === "ats-full") {
    // Always request structured stdout for receipt + optional Obscura gate.
    args.push("--json");
    if (opts.since != null && opts.since !== "") {
      args.push("--since", String(opts.since));
    }
    if (opts.limit != null && opts.limit !== "") {
      const limit = Number(opts.limit);
      if (Number.isFinite(limit) && limit > 0) {
        args.push("--limit", String(Math.floor(limit)));
      }
    }
    if (opts.shuffle) args.push("--shuffle");
    const seeds = normalizeSeeds(opts.seeds);
    if (seeds.length) args.push("--seeds", seeds.join(","));
    // Never pass career-ops --liveness (Playwright); Herald owns Obscura.
  }

  const session = beginScanSession(scanType);
  const inboxUrlsBefore = new Set(
    listInboxJobs({ status: "inbox" }).map((j) => j.url),
  );
  const emitLine = (stream, line) => {
    appendSessionLog(stream, line);
    opts.onLine?.(stream, line);
    const liveOffer = parseLiveOfferLine(line);
    if (!liveOffer) return;
    const remembered = rememberOffer(liveOffer, {
      commitToInbox: commitOffersLive,
    });
    if (remembered?.created) {
      opts.onOffer?.({
        offer: remembered.offer,
        counts: remembered.counts || jobStatusCounts(),
      });
    }
  };

  let result;
  try {
    result = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, args, {
        cwd: code,
        env: {
          ...process.env,
          CAREER_OPS_ROOT: data,
          CAREER_OPS_CODE_ROOT: code,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });

      activeScan = {
        child,
        startedAt: session.startedAt,
        scanType,
      };

      const onAbort = () => {
        try {
          child.kill("SIGTERM");
        } catch {
          /* ignore */
        }
      };
      opts.signal?.addEventListener("abort", onAbort);

      let stdout = "";
      let stderr = "";
      let receipt = null;
      let stdoutBuf = "";
      let stderrBuf = "";

      const handle = (stream, chunk) => {
        const text = chunk.toString("utf8");
        if (stream === "stdout") {
          stdout += text;
          stdoutBuf += text;
        } else {
          stderr += text;
          stderrBuf += text;
        }
        let buf = stream === "stdout" ? stdoutBuf : stderrBuf;
        const lines = buf.split(/\r?\n/);
        const incomplete = lines.pop() ?? "";
        if (stream === "stdout") stdoutBuf = incomplete;
        else stderrBuf = incomplete;
        for (const line of lines) {
          if (!line) continue;
          emitLine(stream, line);
        }
      };

      child.stdout.on("data", (c) => handle("stdout", c));
      child.stderr.on("data", (c) => handle("stderr", c));
      child.on("error", (err) => {
        activeScan = null;
        opts.signal?.removeEventListener("abort", onAbort);
        reject(err);
      });
      child.on("close", (codeExit) => {
        activeScan = null;
        opts.signal?.removeEventListener("abort", onAbort);
        if (stdoutBuf) emitLine("stdout", stdoutBuf);
        if (stderrBuf) emitLine("stderr", stderrBuf);

        const trimmed = stdout.trim();
        if (trimmed) {
          try {
            const start = trimmed.indexOf("{");
            const end = trimmed.lastIndexOf("}");
            if (start >= 0 && end > start) {
              receipt = JSON.parse(trimmed.slice(start, end + 1));
            }
          } catch {
            /* keep raw */
          }
        }
        resolve({
          exitCode: codeExit ?? 1,
          stdout,
          stderr,
          receipt,
          scanType,
        });
      });
    });
  } catch (err) {
    finishScanSession({
      error: err?.message || String(err),
      exitCode: 1,
    });
    try {
      if (session) {
        persistFinishedScan(session, { exitCode: 1 });
      }
    } catch {
      /* ignore persist failure on the error path */
    }
    throw err;
  }

  if (useObscuraLiveness && result.receipt) {
    const offers = Array.isArray(result.receipt.offers)
      ? result.receipt.offers
      : [];
    try {
      const { live, checked, passed, failed } = await filterLiveOffers(offers, {
        onLog: emitLine,
        signal: opts.signal,
      });

      result.receipt = {
        ...result.receipt,
        offers: live,
        postingsKept: live.length,
        livenessChecked: checked,
        livenessPassed: passed,
        livenessFailed: failed,
        saved: false,
      };

      if (wantWrite && live.length) {
        const scanMod = await import(
          pathToFileURL(join(code, "scan.mjs")).href
        );
        const date =
          typeof result.receipt.date === "string" && result.receipt.date
            ? result.receipt.date
            : new Date().toISOString().slice(0, 10);
        // Rebuild offer objects with enough fields for pipeline formatting.
        const toWrite = live.map((o) => ({
          ...o,
          location: o.location || "",
          postedAt: o.postedAt || null,
          source: o.source || "ats-full",
        }));
        await scanMod.appendToPipeline(toWrite);
        if (typeof scanMod.appendToScanHistory === "function") {
          await scanMod.appendToScanHistory(toWrite, date);
        }
        result.receipt.saved = true;
        result.receipt.added = toWrite.length;

        let counts = jobStatusCounts();
        for (const offer of toWrite) {
          const parsed = {
            kind: "offer",
            company: String(offer.company || ""),
            title: String(offer.title || offer.role || ""),
            url: String(offer.url || ""),
            location: offer.location || null,
            postedAt: offer.postedAt || null,
            source: String(offer.source || "ats-full"),
          };
          if (!parsed.url) continue;
          rememberOffer(parsed, { commitToInbox: false });
          try {
            const ingested = ingestOfferToInbox(offerToInboxJob(parsed));
            if (ingested) counts = ingested.counts;
            ensureCompanyForName(parsed.company);
          } catch {
            /* ignore per-offer failures */
          }
          markOffersInInbox([parsed.url]);
          const row = scanSession?.offers.find((o) => o.url === parsed.url);
          opts.onOffer?.({
            offer: row || { ...parsed, inInbox: true },
            counts,
          });
        }
        await flushPipelineExport().catch(() => {});

        emitLine(
          "stderr",
          `[herald] Wrote ${toWrite.length} live offer(s) after Obscura liveness`,
        );
      } else if (wantWrite) {
        emitLine(
          "stderr",
          "[herald] No live offers left after Obscura liveness — nothing written",
        );
      }
    } catch (err) {
      emitLine(
        "stderr",
        `[herald] Obscura liveness failed: ${err?.message || err}`,
      );
      // Surface as non-zero so the UI flags the run.
      if (result.exitCode === 0) result.exitCode = 1;
      result.receipt = {
        ...(result.receipt || {}),
        livenessError: err?.message || String(err),
      };
    }
  }

  const timestampsBefore = new Set(
    listScanRuns({ limit: 100 }).map((r) => String(r.timestamp || "")),
  );

  try {
    await syncFromScannerFiles();
    const inboxJobs = listInboxJobs({ status: "inbox" });
    const inboxUrls = new Set(inboxJobs.map((j) => j.url));
    if (scanSession) {
      for (const offer of scanSession.offers) {
        if (inboxUrls.has(offer.url)) offer.inInbox = true;
      }
      // Portals / scanners that write pipeline.md without live offer JSON:
      // attach only jobs that appeared since this run started.
      if (wantWrite) {
        for (const job of inboxJobs) {
          if (!job.url || inboxUrlsBefore.has(job.url)) continue;
          if (scanSession.offers.some((o) => o.url === job.url)) continue;
          scanSession.offers.push({
            company: job.company || "",
            title: job.role || "",
            url: job.url,
            location: job.location || null,
            postedAt: job.postedAt || null,
            source: job.labels?.source || scanType,
            inInbox: true,
          });
          opts.onOffer?.({
            offer: scanSession.offers[scanSession.offers.length - 1],
            counts: jobStatusCounts(),
          });
        }
      }
    }
    for (const job of inboxJobs) {
      try {
        ensureCompanyForName(job.company);
      } catch {
        /* ignore */
      }
    }
    opts.onOffer?.({
      offer: null,
      counts: jobStatusCounts(),
      sync: true,
      offers: getScanSession()?.offers || [],
    });
  } catch (err) {
    emitLine(
      "stderr",
      `[herald] failed to sync scanner files into SQLite: ${err?.message || err}`,
    );
  }

  await flushPipelineExport().catch(() => {});

  finishScanSession({
    receipt: result.receipt || null,
    exitCode: result.exitCode,
    error:
      result.exitCode && result.exitCode !== 0
        ? `Scan exited with code ${result.exitCode}`
        : null,
  });

  try {
    const runId = persistFinishedScan(session, {
      receipt: result.receipt || null,
      exitCode: result.exitCode,
      timestampsBefore,
    });
    emitLine("stderr", `[herald] Recorded scan run #${runId} in history`);
    try {
      const offers = scanSession?.offers || [];
      const found = offers.length;
      const added = offers.filter((o) => o.inInbox).length;
      const failed = Boolean(result.exitCode && result.exitCode !== 0);
      logActivity({
        kind: "scan_completed",
        message: failed
          ? `${scanType} scan failed (exit ${result.exitCode}); ${added} new in inbox`
          : `${scanType} scan finished: ${found} found, ${added} new in inbox`,
        details: { runId, scanType, found, added, exitCode: result.exitCode },
      });
    } catch {
      /* activity logging is best effort */
    }
  } catch (err) {
    emitLine(
      "stderr",
      `[herald] failed to record scan history: ${err?.message || err}`,
    );
  }

  return result;
}

/**
 * Recent scan runs from SQLite (newest first).
 * Includes an in-memory "running" row when a scan is active so the UI table
 * shows live work alongside completed history.
 * @param {{ limit?: number }} [opts]
 */
export async function listScanHistory(opts = {}) {
  await ensureDataLayout();
  // Recover a finished in-memory session that never made it into SQLite
  // (e.g. Reverse ATS before history persistence, or a crash after inbox sync).
  persistSessionIfNeeded();
  const limit = opts.limit;
  const runs = listScanRuns({ limit });
  const active = getActiveScan();
  if (active) {
    const offers = scanSession?.offers || [];
    runs.unshift({
      id: "active",
      timestamp: active.startedAt,
      status: "running",
      scanType: active.scanType,
      live: true,
      found: offers.length,
      added: offers.filter((o) => o.inInbox).length,
      new_added: offers.filter((o) => o.inInbox).length,
    });
    if (typeof limit === "number" && Number.isFinite(limit) && limit > 0) {
      runs.length = Math.min(runs.length, Math.floor(limit));
    }
  }
  return { runs, path: scanRunsPath(), source: "sqlite" };
}

/**
 * One scan run by SQLite id.
 * @param {number|string} id
 */
export async function getScanHistoryRun(id) {
  await ensureDataLayout();
  const run = getScanRun(id);
  return { run, path: scanRunsPath(), source: "sqlite" };
}
