export type ScanKind =
  | "ats-full"
  | "portals"
  | "hn"
  | "dayforce"
  | "freehire"
  | "unknown";

export type AtsSourceStatus =
  | "queued"
  | "active"
  | "done"
  | "noisy"
  | "aborted"
  | "skipped";

export type AtsSourceProgress = {
  ats: string;
  status: AtsSourceStatus;
  companies: number | null;
  scanned: number;
  matches: number;
  unreachable: number | null;
  retired: number | null;
  warnings: string[];
};

export type ScanProgressEventKind =
  | "run_start"
  | "ats_start"
  | "ats_done"
  | "progress"
  | "warning"
  | "breaker"
  | "complete";

export type ScanProgressEvent = {
  kind: ScanProgressEventKind;
  ats?: string;
  label: string;
  detail?: string;
  metrics?: Record<string, number | string>;
};

export type ScanProgress = {
  detected: boolean;
  kind: ScanKind;
  atsList: string[];
  sinceDays: number | null;
  limit: number | null;
  shuffled: boolean;
  sources: AtsSourceProgress[];
  events: ScanProgressEvent[];
  matches: number;
  companiesScanned: number;
  activeAts: string | null;
  complete: boolean;
  scannedLabel: string;
  matchesLabel: string;
  activeLabel: string;
};

/** @deprecated Prefer ScanProgress — kept for existing imports. */
export type AtsFullProgress = ScanProgress;

export type LogLine = { stream?: string; line: string };

const ATS_HEADER_RE = /Reverse ATS scan\s+[—–-]\s+(.+)$/i;
const ATS_START_RE = /⚙\s+(\S+)\s+[—-]\s+(\d+)\s+companies/i;
const ATS_SKIP_RE =
  /⚙\s+(\S+)\s+[—-]\s+already complete in resumed checkpoint/i;
const SEED_START_RE =
  /🌱\s+.+?\((\S+)\)\s+[—–-]\s+fetching portfolio/i;
const HISTORY_START_RE =
  /🌱\s+Application history\s+[—–-]\s+(\d+)\s+unique ATS board/i;
const ATS_PROGRESS_RE = /(\d+)\/(\d+)\s+scanned,\s+(\d+)\s+total matches/i;
const ATS_DONE_RE =
  /done\s*\((\d+)\s+unreachable boards(?:,\s+(\d+)\s+retired boards skipped)?/i;
const SEED_DONE_RE =
  /done\s*[—–-]\s+(\d+)\s+companies probed,\s+(\d+)\s+matches\s*\(([^)]*)\)/i;
const HISTORY_DONE_RE =
  /done\s*[—–-]\s+(\d+)\s+board\(s\) probed,\s+(\d+)\s+without a scanner provider\s*\(([^)]*)\)/i;
const WARNING_RE = /⚠️\s+(\S+):\s*(.+)$/;
const BREAKER_RE = /circuit breaker open/i;
const PARKED_RE = /⏸\s+parked\s+(\S+?)(?:\/(\S+))?:\s*(.+)$/i;
const STOPPED_RE = /⛔\s+(?:stopped\s+(\S+?)(?:\/(\S+))?:\s*(.+)|(.+))$/i;
const SUMMARY_MARKER = "::career-ops:scan-summary::";
const LIVENESS_START_RE =
  /\[(?:herald|project-x)\]\s+Verifying liveness of\s+(\d+)\s+match/i;
const LIVENESS_DONE_RE =
  /\[(?:herald|project-x)\]\s+Obscura liveness:\s+(\d+)\/(\d+)\s+passed/i;

const PORTALS_HEADER_RE =
  /^Scanning\s+(.+?)\s+via providers$/i;
const PORTALS_HEARTBEAT_RE =
  /^\[(\d{2}:\d{2}:\d{2})\]\s+scan:\s+(\d+)\/(\d+)\s+sources done$/i;
const PORTALS_RETRY_RE =
  /^scan:\s+retrying\s+(\d+)\s+board\(s\) that failed on a transient error/i;
const PORTALS_NEW_OFFERS_RE = /^New offers added:\s+(\d+)/i;
const PORTALS_TOTAL_FOUND_RE = /^Total jobs found:\s+(\d+)/i;

const HN_FETCH_RE = /🔍\s+Fetching latest HN Hiring data/i;
const HN_AI_RE = /✨\s+AI Key detected/i;
const HN_KEYWORD_RE = /⚠️\s+No AI key\. Using keyword filtering mode/i;
const HN_MATCH_RE = /✅\s+(?:AI )?Match:\s+(.+)$/i;
const HN_SUMMARY_FETCHED_RE = /^Postings fetched:\s+(\d+)/i;
const HN_SUMMARY_OFFERS_RE = /^New offers:\s+(\d+)/i;

const DAYFORCE_SCAN_RE =
  /^Scanning\s+(\S+)\/(\S+)\.\.\.\s*(.*)$/i;
const DAYFORCE_EMPTY_RE = /No dayforce_boards configured/i;
const DAYFORCE_NEW_OFFERS_RE = /^New offers:\s+(\d+)/i;
const DAYFORCE_BOARDS_RE = /^Boards scanned:\s+(\d+)/i;

function emptySource(ats: string): AtsSourceProgress {
  return {
    ats,
    status: "queued",
    companies: null,
    scanned: 0,
    matches: 0,
    unreachable: null,
    retired: null,
    warnings: [],
  };
}

function ensureSource(
  byAts: Map<string, AtsSourceProgress>,
  order: string[],
  ats: string,
): AtsSourceProgress {
  let src = byAts.get(ats);
  if (!src) {
    src = emptySource(ats);
    byAts.set(ats, src);
    order.push(ats);
  }
  return src;
}

function normalizeSeedId(id: string): string {
  const cleaned = id.trim().toLowerCase();
  if (!cleaned) return cleaned;
  return cleaned.endsWith("-seed") ? cleaned : `${cleaned}-seed`;
}

function parseOfferLine(line: string): boolean {
  const raw = line.trim();
  const start = raw.indexOf("{");
  if (start < 0) return false;
  try {
    const ev = JSON.parse(raw.slice(start)) as { kind?: string };
    return ev?.kind === "offer";
  } catch {
    return false;
  }
}

function truncateDetail(text: string, max = 120): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (cleaned.length <= max) return cleaned;
  return `${cleaned.slice(0, max - 1)}…`;
}

function parseParenErrors(extra: string): number {
  const m = extra.match(/(\d+)\s+errors?/i);
  return m ? Number(m[1]) : 0;
}

function parseSeedDoneExtras(extra: string): {
  errors: number;
  noBoard: number;
} {
  const noBoardM = extra.match(/(\d+)\s+with no board found/i);
  return {
    errors: parseParenErrors(extra),
    noBoard: noBoardM ? Number(noBoardM[1]) : 0,
  };
}

function emptyProgress(
  kind: ScanKind,
  labels?: Partial<
    Pick<ScanProgress, "scannedLabel" | "matchesLabel" | "activeLabel">
  >,
): ScanProgress {
  return {
    detected: false,
    kind,
    atsList: [],
    sinceDays: null,
    limit: null,
    shuffled: false,
    sources: [],
    events: [],
    matches: 0,
    companiesScanned: 0,
    activeAts: null,
    complete: false,
    scannedLabel: labels?.scannedLabel ?? "Companies scanned",
    matchesLabel: labels?.matchesLabel ?? "Matches",
    activeLabel: labels?.activeLabel ?? "Current source",
  };
}

function recomputeCompaniesScanned(
  order: string[],
  byAts: Map<string, AtsSourceProgress>,
): number {
  let companiesScanned = 0;
  for (const id of order) {
    const s = byAts.get(id);
    if (!s) continue;
    if (s.status === "active") companiesScanned += s.scanned || 0;
    else if (
      s.status === "done" ||
      s.status === "noisy" ||
      s.status === "aborted" ||
      s.status === "skipped"
    ) {
      companiesScanned += s.companies ?? s.scanned ?? 0;
    }
  }
  return companiesScanned;
}

function maybeCompleteSources(
  order: string[],
  byAts: Map<string, AtsSourceProgress>,
  activeAts: string | null,
  events: ScanProgressEvent[],
  matches: number,
  companiesScanned: number,
): boolean {
  const started = order.filter((id) => {
    const s = byAts.get(id);
    return s && s.status !== "queued";
  });
  if (started.length === 0 || activeAts) return false;
  const allFinished = started.every((id) => {
    const s = byAts.get(id)!;
    return (
      s.status === "done" ||
      s.status === "noisy" ||
      s.status === "aborted" ||
      s.status === "skipped"
    );
  });
  if (!allFinished) return false;
  const pendingQueued = order.some((id) => byAts.get(id)?.status === "queued");
  if (pendingQueued) return false;
  if (!events.some((e) => e.kind === "complete")) {
    events.push({
      kind: "complete",
      label: "Scan sources finished",
      metrics: { matches, companiesScanned },
    });
  }
  return true;
}

function pushSummaryComplete(
  events: ScanProgressEvent[],
  matches: number,
  companiesScanned: number,
  label = "Scan summary",
) {
  if (events.some((e) => e.kind === "complete")) return;
  events.push({
    kind: "complete",
    label,
    metrics: { matches, companiesScanned },
  });
}

/**
 * Derive Reverse ATS checklist + key-event timeline from streamed scanner logs.
 * Covers directory ATS sources, VC seeds, and history seeds from scan-ats-full.mjs.
 */
export function parseAtsFullProgress(logs: LogLine[]): ScanProgress {
  const byAts = new Map<string, AtsSourceProgress>();
  const order: string[] = [];
  const events: ScanProgressEvent[] = [];

  let detected = false;
  let atsList: string[] = [];
  let sinceDays: number | null = null;
  let limit: number | null = null;
  let shuffled = false;
  let dryRun = false;
  let activeAts: string | null = null;
  let matches = 0;
  let companiesScanned = 0;
  let complete = false;
  let matchesAtAtsStart = 0;

  const finishActive = (
    unreachable: number | null,
    retired: number | null,
    opts?: {
      companies?: number | null;
      seedMatches?: number | null;
      errors?: number | null;
      noBoard?: number | null;
      noisyIfUnreachable?: boolean;
      detail?: string;
    },
  ) => {
    if (!activeAts) return;
    const src = ensureSource(byAts, order, activeAts);
    const seedMatches = opts?.seedMatches;
    src.matches =
      seedMatches != null && Number.isFinite(seedMatches)
        ? seedMatches
        : Math.max(0, matches - matchesAtAtsStart);
    if (opts?.companies != null && Number.isFinite(opts.companies)) {
      src.companies = opts.companies;
      src.scanned = opts.companies;
    }
    if (unreachable != null) src.unreachable = unreachable;
    if (retired != null) src.retired = retired;
    const errors = opts?.errors ?? 0;
    const noisyIfUnreachable = opts?.noisyIfUnreachable ?? true;
    if (src.status === "aborted") {
      // keep aborted
    } else if (
      errors > 0 ||
      src.warnings.length > 0 ||
      (noisyIfUnreachable && (unreachable ?? 0) > 0)
    ) {
      src.status = "noisy";
    } else {
      src.status = "done";
    }
    if (src.companies != null) src.scanned = src.companies;
    const noBoard = opts?.noBoard;
    events.push({
      kind: "ats_done",
      ats: activeAts,
      label: `${activeAts} done`,
      detail:
        opts?.detail ??
        (noBoard != null || errors > 0
          ? `${errors} error${errors === 1 ? "" : "s"}` +
            (noBoard != null ? `, ${noBoard} no board` : "")
          : unreachable != null
            ? `${unreachable} unreachable` +
              (retired != null ? `, ${retired} retired skipped` : "")
            : undefined),
      metrics: {
        matches: src.matches,
        ...(src.companies != null ? { companies: src.companies } : {}),
        ...(unreachable != null ? { unreachable } : {}),
        ...(retired != null ? { retired } : {}),
        ...(errors > 0 ? { errors } : {}),
        ...(noBoard != null ? { noBoard } : {}),
      },
    });
    activeAts = null;
  };

  for (const row of logs) {
    const line = String(row.line ?? "");
    const trimmed = line.trim();
    if (!trimmed) continue;

    const header = trimmed.match(ATS_HEADER_RE);
    if (header) {
      detected = true;
      const parts = header[1].split("|").map((p) => p.trim()).filter(Boolean);
      atsList = [];
      sinceDays = null;
      limit = null;
      shuffled = false;
      dryRun = false;
      for (const part of parts) {
        const atsM = part.match(/^ats:\s*(.+)$/i);
        if (atsM) {
          for (const id of atsM[1].split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
            ensureSource(byAts, order, id);
            if (!atsList.includes(id)) atsList.push(id);
          }
          continue;
        }
        const seedsM = part.match(/^seeds:\s*(.+)$/i);
        if (seedsM) {
          for (const raw of seedsM[1].split(",").map((s) => s.trim()).filter(Boolean)) {
            const id = normalizeSeedId(raw);
            ensureSource(byAts, order, id);
            if (!atsList.includes(id)) atsList.push(id);
          }
          continue;
        }
        if (/^history seeds$/i.test(part)) {
          const id = "history-seeds";
          ensureSource(byAts, order, id);
          if (!atsList.includes(id)) atsList.push(id);
          continue;
        }
        const sinceM = part.match(/^since\s+(\d+)d$/i);
        if (sinceM) {
          sinceDays = Number(sinceM[1]);
          continue;
        }
        const limitM = part.match(/^limit\s+(\d+)\/ats$/i);
        if (limitM) {
          limit = Number(limitM[1]);
          continue;
        }
        if (/^shuffled$/i.test(part)) {
          shuffled = true;
          continue;
        }
        if (/^dry\s*run$/i.test(part)) dryRun = true;
      }
      events.push({
        kind: "run_start",
        label: "Reverse ATS scan started",
        detail: [
          atsList.length ? `${atsList.length} sources` : null,
          sinceDays != null ? `since ${sinceDays}d` : null,
          limit != null ? `limit ${limit}/ats` : null,
          shuffled ? "shuffled" : null,
          dryRun ? "dry run" : null,
        ]
          .filter(Boolean)
          .join(" · "),
      });
      continue;
    }

    if (parseOfferLine(trimmed)) {
      detected = true;
      matches += 1;
      if (activeAts) {
        const src = ensureSource(byAts, order, activeAts);
        src.matches = Math.max(0, matches - matchesAtAtsStart);
      }
      continue;
    }

    const skip = trimmed.match(ATS_SKIP_RE);
    if (skip) {
      detected = true;
      const ats = skip[1].toLowerCase();
      const src = ensureSource(byAts, order, ats);
      src.status = "skipped";
      events.push({
        kind: "ats_done",
        ats,
        label: `${ats} skipped`,
        detail: "already complete in checkpoint",
      });
      continue;
    }

    const start = trimmed.match(ATS_START_RE);
    if (start) {
      detected = true;
      if (activeAts) finishActive(null, null);
      const ats = start[1].toLowerCase();
      const companies = Number(start[2]);
      const src = ensureSource(byAts, order, ats);
      src.status = "active";
      src.companies = Number.isFinite(companies) ? companies : null;
      src.scanned = 0;
      src.matches = 0;
      matchesAtAtsStart = matches;
      activeAts = ats;
      events.push({
        kind: "ats_start",
        ats,
        label: `Scanning ${ats}`,
        metrics: { companies: src.companies ?? 0 },
      });
      continue;
    }

    const seedStart = trimmed.match(SEED_START_RE);
    if (seedStart) {
      detected = true;
      if (activeAts) finishActive(null, null, { noisyIfUnreachable: false });
      const ats = normalizeSeedId(seedStart[1]);
      const src = ensureSource(byAts, order, ats);
      src.status = "active";
      src.companies = null;
      src.scanned = 0;
      src.matches = 0;
      matchesAtAtsStart = matches;
      activeAts = ats;
      events.push({
        kind: "ats_start",
        ats,
        label: `Scanning ${ats}`,
        detail: "fetching portfolio",
      });
      continue;
    }

    const historyStart = trimmed.match(HISTORY_START_RE);
    if (historyStart) {
      detected = true;
      if (activeAts) finishActive(null, null, { noisyIfUnreachable: false });
      const ats = "history-seeds";
      const boards = Number(historyStart[1]);
      const src = ensureSource(byAts, order, ats);
      src.status = "active";
      src.companies = Number.isFinite(boards) ? boards : null;
      src.scanned = 0;
      src.matches = 0;
      matchesAtAtsStart = matches;
      activeAts = ats;
      events.push({
        kind: "ats_start",
        ats,
        label: "Scanning history seeds",
        metrics: { boards: src.companies ?? 0 },
      });
      continue;
    }

    const prog = trimmed.match(ATS_PROGRESS_RE);
    if (prog) {
      detected = true;
      const scanned = Number(prog[1]);
      const total = Number(prog[2]);
      const totalMatches = Number(prog[3]);
      if (Number.isFinite(totalMatches)) matches = totalMatches;
      if (activeAts) {
        const src = ensureSource(byAts, order, activeAts);
        if (Number.isFinite(scanned)) src.scanned = scanned;
        if (Number.isFinite(total)) src.companies = total;
        src.matches = Math.max(0, matches - matchesAtAtsStart);
      }
      continue;
    }

    const seedDone = trimmed.match(SEED_DONE_RE);
    if (seedDone) {
      detected = true;
      const companies = Number(seedDone[1]);
      const seedMatches = Number(seedDone[2]);
      const extras = parseSeedDoneExtras(seedDone[3] || "");
      finishActive(extras.noBoard, null, {
        companies: Number.isFinite(companies) ? companies : null,
        seedMatches: Number.isFinite(seedMatches) ? seedMatches : null,
        errors: extras.errors,
        noBoard: extras.noBoard,
        noisyIfUnreachable: false,
      });
      continue;
    }

    const historyDone = trimmed.match(HISTORY_DONE_RE);
    if (historyDone) {
      detected = true;
      const boards = Number(historyDone[1]);
      const unsupported = Number(historyDone[2]);
      const errors = parseParenErrors(historyDone[3] || "");
      finishActive(
        Number.isFinite(unsupported) ? unsupported : null,
        null,
        {
          companies: Number.isFinite(boards) ? boards : null,
          seedMatches: Math.max(0, matches - matchesAtAtsStart),
          errors,
          noisyIfUnreachable: false,
          detail: `${unsupported} without provider` +
            (errors ? `, ${errors} errors` : ""),
        },
      );
      continue;
    }

    const done = trimmed.match(ATS_DONE_RE);
    if (done) {
      detected = true;
      const unreachable = Number(done[1]);
      const retired = done[2] != null ? Number(done[2]) : 0;
      finishActive(
        Number.isFinite(unreachable) ? unreachable : null,
        Number.isFinite(retired) ? retired : null,
      );
      continue;
    }

    const parked = trimmed.match(PARKED_RE);
    if (parked) {
      detected = true;
      const ats = (parked[1] || activeAts || "scan").toLowerCase();
      const src = ensureSource(byAts, order, ats);
      const detail = truncateDetail(parked[3] || trimmed);
      if (!src.warnings.includes(detail)) src.warnings.push(detail);
      src.status = "aborted";
      events.push({
        kind: "breaker",
        ats,
        label: `${ats} parked`,
        detail,
      });
      continue;
    }

    const stopped = trimmed.match(STOPPED_RE);
    if (stopped) {
      detected = true;
      const ats = (stopped[1] || activeAts || "scan").toLowerCase();
      const detail = truncateDetail(stopped[3] || stopped[4] || trimmed);
      if (stopped[1]) {
        const src = ensureSource(byAts, order, ats);
        if (!src.warnings.includes(detail)) src.warnings.push(detail);
        src.status = "aborted";
      }
      events.push({
        kind: "breaker",
        ats: stopped[1] ? ats : undefined,
        label: stopped[1] ? `${ats} stopped` : "Sweep stopped",
        detail,
      });
      continue;
    }

    const warn = trimmed.match(WARNING_RE);
    if (warn) {
      detected = true;
      const ats = warn[1].toLowerCase().replace(/:$/, "");
      const message = warn[2].trim();
      const src = ensureSource(byAts, order, ats);
      const short = truncateDetail(message);
      if (!src.warnings.includes(short)) src.warnings.push(short);
      const isBreaker = BREAKER_RE.test(message);
      if (isBreaker) {
        src.status = "aborted";
        events.push({
          kind: "breaker",
          ats,
          label: `${ats} circuit breaker`,
          detail: short,
        });
      } else {
        events.push({
          kind: "warning",
          ats,
          label: `${ats} warning`,
          detail: short,
        });
      }
      continue;
    }

    const liveStart = trimmed.match(LIVENESS_START_RE);
    if (liveStart) {
      detected = true;
      events.push({
        kind: "progress",
        label: "Obscura liveness",
        detail: `verifying ${liveStart[1]} match(es)`,
      });
      continue;
    }

    const liveDone = trimmed.match(LIVENESS_DONE_RE);
    if (liveDone) {
      detected = true;
      events.push({
        kind: "progress",
        label: "Obscura liveness finished",
        metrics: {
          passed: Number(liveDone[1]),
          total: Number(liveDone[2]),
        },
      });
      continue;
    }

    if (trimmed === SUMMARY_MARKER) {
      detected = true;
      complete = true;
      companiesScanned = recomputeCompaniesScanned(order, byAts);
      pushSummaryComplete(events, matches, companiesScanned, "Reverse ATS summary");
      continue;
    }
  }

  companiesScanned = recomputeCompaniesScanned(order, byAts);
  if (!complete) {
    complete = maybeCompleteSources(
      order,
      byAts,
      activeAts,
      events,
      matches,
      companiesScanned,
    );
  }

  return {
    detected,
    kind: "ats-full",
    atsList,
    sinceDays,
    limit,
    shuffled,
    sources: order.map((id) => byAts.get(id)!),
    events,
    matches,
    companiesScanned,
    activeAts,
    complete,
    scannedLabel: "Companies scanned",
    matchesLabel: "Matches",
    activeLabel: "Current source",
  };
}

/** Portals scan.mjs — header + stderr heartbeat every 25 sources. */
export function parsePortalsProgress(logs: LogLine[]): ScanProgress {
  const events: ScanProgressEvent[] = [];
  const byAts = new Map<string, AtsSourceProgress>();
  const order: string[] = [];
  const src = ensureSource(byAts, order, "portals");

  let detected = false;
  let matches = 0;
  let companiesScanned = 0;
  let complete = false;
  let dryRun = false;

  for (const row of logs) {
    const trimmed = String(row.line ?? "").trim();
    if (!trimmed) continue;

    const header = trimmed.match(PORTALS_HEADER_RE);
    if (header) {
      detected = true;
      src.status = "active";
      events.push({
        kind: "run_start",
        label: "Portal scan started",
        detail: header[1],
      });
      const companyM = header[1].match(/(\d+)\s+companies/i);
      const boardM = header[1].match(/(\d+)\s+job boards/i);
      const total =
        (companyM ? Number(companyM[1]) : 0) + (boardM ? Number(boardM[1]) : 0);
      if (total > 0) src.companies = total;
      continue;
    }

    if (/^\(dry run/i.test(trimmed)) {
      dryRun = true;
      continue;
    }

    const beat = trimmed.match(PORTALS_HEARTBEAT_RE);
    if (beat) {
      detected = true;
      src.status = "active";
      const done = Number(beat[2]);
      const total = Number(beat[3]);
      if (Number.isFinite(done)) {
        src.scanned = done;
        companiesScanned = done;
      }
      if (Number.isFinite(total)) src.companies = total;
      events.push({
        kind: "progress",
        ats: "portals",
        label: `Sources ${done}/${total}`,
        detail: beat[1] ? `at ${beat[1]}` : undefined,
        metrics: { done, total },
      });
      continue;
    }

    const retry = trimmed.match(PORTALS_RETRY_RE);
    if (retry) {
      detected = true;
      events.push({
        kind: "warning",
        ats: "portals",
        label: "Retrying transient board failures",
        detail: `${retry[1]} board(s)`,
      });
      continue;
    }

    const found = trimmed.match(PORTALS_TOTAL_FOUND_RE);
    if (found) {
      detected = true;
      continue;
    }

    const offers = trimmed.match(PORTALS_NEW_OFFERS_RE);
    if (offers) {
      detected = true;
      matches = Number(offers[1]) || matches;
      continue;
    }

    if (trimmed === SUMMARY_MARKER) {
      detected = true;
      complete = true;
      src.status = src.warnings.length ? "noisy" : "done";
      if (src.companies != null) src.scanned = src.companies;
      companiesScanned = src.scanned || companiesScanned;
      src.matches = matches;
      pushSummaryComplete(
        events,
        matches,
        companiesScanned,
        dryRun ? "Portal summary (dry run)" : "Portal summary",
      );
      continue;
    }
  }

  return {
    ...emptyProgress("portals", {
      scannedLabel: "Sources done",
      matchesLabel: "New offers",
      activeLabel: "Phase",
    }),
    detected,
    sources: detected ? order.map((id) => byAts.get(id)!) : [],
    events,
    matches,
    companiesScanned,
    activeAts: complete ? null : detected ? "portals" : null,
    complete,
  };
}

/** scan-hn.mjs — fetch → AI/keyword mode → match counts → summary. */
export function parseHnProgress(logs: LogLine[]): ScanProgress {
  const events: ScanProgressEvent[] = [];
  const byAts = new Map<string, AtsSourceProgress>();
  const order: string[] = [];
  const src = ensureSource(byAts, order, "hn");

  let detected = false;
  let matches = 0;
  let companiesScanned = 0;
  let complete = false;

  for (const row of logs) {
    const trimmed = String(row.line ?? "").trim();
    if (!trimmed) continue;

    if (HN_FETCH_RE.test(trimmed)) {
      detected = true;
      src.status = "active";
      events.push({
        kind: "run_start",
        label: "HN hiring scan started",
        detail: "fetching latest thread",
      });
      continue;
    }

    if (HN_AI_RE.test(trimmed)) {
      detected = true;
      events.push({
        kind: "ats_start",
        ats: "hn",
        label: "AI extraction mode",
        detail: "Gemini",
      });
      continue;
    }

    if (HN_KEYWORD_RE.test(trimmed)) {
      detected = true;
      events.push({
        kind: "ats_start",
        ats: "hn",
        label: "Keyword filtering mode",
      });
      continue;
    }

    const match = trimmed.match(HN_MATCH_RE);
    if (match) {
      detected = true;
      matches += 1;
      src.matches = matches;
      continue;
    }

    const fetched = trimmed.match(HN_SUMMARY_FETCHED_RE);
    if (fetched) {
      detected = true;
      companiesScanned = Number(fetched[1]) || companiesScanned;
      src.companies = companiesScanned;
      src.scanned = companiesScanned;
      continue;
    }

    const offers = trimmed.match(HN_SUMMARY_OFFERS_RE);
    if (offers) {
      detected = true;
      matches = Number(offers[1]) || matches;
      src.matches = matches;
      continue;
    }

    if (trimmed === SUMMARY_MARKER) {
      detected = true;
      complete = true;
      src.status = "done";
      pushSummaryComplete(events, matches, companiesScanned, "HN summary");
      continue;
    }
  }

  return {
    ...emptyProgress("hn", {
      scannedLabel: "Postings fetched",
      matchesLabel: "New offers",
      activeLabel: "Mode",
    }),
    detected,
    sources: detected ? order.map((id) => byAts.get(id)!) : [],
    events,
    matches,
    companiesScanned,
    activeAts: complete ? null : detected ? "hn" : null,
    complete,
  };
}

/** scan-dayforce.mjs — per-board Scanning lines. */
export function parseDayforceProgress(logs: LogLine[]): ScanProgress {
  const events: ScanProgressEvent[] = [];
  const byAts = new Map<string, AtsSourceProgress>();
  const order: string[] = [];

  let detected = false;
  let matches = 0;
  let companiesScanned = 0;
  let complete = false;
  let activeAts: string | null = null;

  for (const row of logs) {
    const trimmed = String(row.line ?? "").trim();
    if (!trimmed) continue;

    if (DAYFORCE_EMPTY_RE.test(trimmed)) {
      detected = true;
      events.push({
        kind: "run_start",
        label: "Dayforce scan",
        detail: "no boards configured",
      });
      complete = true;
      pushSummaryComplete(events, 0, 0, "Dayforce summary");
      continue;
    }

    const board = trimmed.match(DAYFORCE_SCAN_RE);
    if (board) {
      detected = true;
      const id = `${board[1]}/${board[2]}`.toLowerCase();
      const result = (board[3] || "").trim();
      const src = ensureSource(byAts, order, id);

      if (!events.some((e) => e.kind === "run_start")) {
        events.push({
          kind: "run_start",
          label: "Dayforce scan started",
        });
      }

      if (!result) {
        // Partial write before result is appended on same logical line; treat as start.
        src.status = "active";
        activeAts = id;
        events.push({
          kind: "ats_start",
          ats: id,
          label: `Scanning ${id}`,
        });
        continue;
      }

      activeAts = null;
      companiesScanned += 1;
      src.scanned = 1;
      src.companies = 1;

      if (/^ERROR$/i.test(result)) {
        src.status = "noisy";
        events.push({
          kind: "ats_done",
          ats: id,
          label: `${id} error`,
        });
      } else if (/^SKIPPED/i.test(result)) {
        src.status = "skipped";
        events.push({
          kind: "ats_done",
          ats: id,
          label: `${id} skipped`,
          detail: result,
        });
      } else {
        src.status = "done";
        const foundM = result.match(/(\d+)\s+found/i);
        const passedM = result.match(/(\d+)\s+passed filters/i);
        const found = foundM ? Number(foundM[1]) : 0;
        const passed = passedM ? Number(passedM[1]) : 0;
        src.matches = passed;
        matches += passed;
        events.push({
          kind: "ats_done",
          ats: id,
          label: `${id} done`,
          detail: result,
          metrics: { found, passed },
        });
      }
      continue;
    }

    const offers = trimmed.match(DAYFORCE_NEW_OFFERS_RE);
    if (offers) {
      detected = true;
      matches = Number(offers[1]) || matches;
      continue;
    }

    const boards = trimmed.match(DAYFORCE_BOARDS_RE);
    if (boards) {
      detected = true;
      companiesScanned = Number(boards[1]) || companiesScanned;
      continue;
    }

    if (trimmed === SUMMARY_MARKER) {
      detected = true;
      complete = true;
      activeAts = null;
      pushSummaryComplete(events, matches, companiesScanned, "Dayforce summary");
      continue;
    }
  }

  return {
    ...emptyProgress("dayforce", {
      scannedLabel: "Boards scanned",
      matchesLabel: "New offers",
      activeLabel: "Current board",
    }),
    detected,
    sources: order.map((id) => byAts.get(id)!),
    events,
    matches,
    companiesScanned,
    activeAts,
    complete,
  };
}

function detectKind(logs: LogLine[]): ScanKind | null {
  for (const row of logs) {
    const trimmed = String(row.line ?? "").trim();
    if (!trimmed) continue;
    if (ATS_HEADER_RE.test(trimmed) || /⚙\s+\S+/.test(trimmed) || SEED_START_RE.test(trimmed) || HISTORY_START_RE.test(trimmed)) {
      return "ats-full";
    }
    if (PORTALS_HEADER_RE.test(trimmed) || PORTALS_HEARTBEAT_RE.test(trimmed)) {
      return "portals";
    }
    if (HN_FETCH_RE.test(trimmed) || /^HN Scan\s+[—–-]/i.test(trimmed)) {
      return "hn";
    }
    if (DAYFORCE_SCAN_RE.test(trimmed) || DAYFORCE_EMPTY_RE.test(trimmed) || /^Dayforce Scan\s+[—–-]/i.test(trimmed)) {
      return "dayforce";
    }
    if (parseOfferLine(trimmed)) return "ats-full";
  }
  return null;
}

/**
 * Parse progress for any Herald scan type. Prefer scanType when known;
 * otherwise auto-detect from log fingerprints.
 */
export function parseScanProgress(
  logs: LogLine[],
  scanType?: string | null,
): ScanProgress {
  const preferred =
    scanType === "ats-full" ||
    scanType === "portals" ||
    scanType === "hn" ||
    scanType === "dayforce" ||
    scanType === "freehire"
      ? scanType
      : detectKind(logs);

  if (preferred === "freehire") return parseFreehireProgress(logs);
  if (preferred === "portals") return parsePortalsProgress(logs);
  if (preferred === "hn") return parseHnProgress(logs);
  if (preferred === "dayforce") return parseDayforceProgress(logs);
  if (preferred === "ats-full") return parseAtsFullProgress(logs);

  // Unknown / empty — try ats-full last so offer JSON still counts.
  const ats = parseAtsFullProgress(logs);
  if (ats.detected) return ats;
  const portals = parsePortalsProgress(logs);
  if (portals.detected) return portals;
  const hn = parseHnProgress(logs);
  if (hn.detected) return hn;
  const dayforce = parseDayforceProgress(logs);
  if (dayforce.detected) return dayforce;
  const freehire = parseFreehireProgress(logs);
  if (freehire.detected) return freehire;
  return emptyProgress("unknown");
}

export function isAtsFullScanType(scanType?: string | null): boolean {
  return scanType === "ats-full";
}

export function isStructuredScanType(scanType?: string | null): boolean {
  return (
    scanType === "ats-full" ||
    scanType === "portals" ||
    scanType === "hn" ||
    scanType === "dayforce" ||
    scanType === "freehire"
  );
}

function parseFreehireProgress(logs: LogLine[]): ScanProgress {
  const lines = logs.map((l) => String(l.line ?? ""));
  let matches = 0;
  let detected = false;
  let complete = false;
  let limit: number | null = null;
  const events: ScanProgressEvent[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed.includes("[freehire] Searching")) {
      detected = true;
      events.push({
        kind: "run_start",
        label: "freehire search started",
        detail: trimmed,
      });
      const lim = trimmed.match(/"limit":\s*(\d+)/);
      if (lim) limit = Number(lim[1]);
    }
    if (trimmed.includes("[freehire]") && trimmed.includes("hit(s)")) {
      detected = true;
      complete = true;
      events.push({ kind: "complete", label: "freehire search finished", detail: trimmed });
    }
    try {
      const start = trimmed.indexOf("{");
      if (start < 0) continue;
      const ev = JSON.parse(trimmed.slice(start));
      if (ev?.kind === "offer") {
        detected = true;
        matches += 1;
      }
    } catch {
      /* ignore */
    }
  }

  return {
    ...emptyProgress("freehire", {
      scannedLabel: "Jobs fetched",
      matchesLabel: "Offers",
      activeLabel: "Source",
    }),
    detected,
    complete,
    matches,
    companiesScanned: matches,
    limit,
    events,
    activeAts: detected && !complete ? "freehire" : null,
    sources: detected
      ? [
          {
            ats: "freehire",
            status: complete ? "done" : "active",
            companies: limit,
            scanned: matches,
            matches,
            unreachable: null,
            retired: null,
            warnings: [],
          },
        ]
      : [],
  };
}
