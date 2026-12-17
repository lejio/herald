/**
 * In-process worker registry for evaluate / pdf / cover / auto-filter.
 * SSE-friendly: startWorker returns an id; callers poll or stream logs.
 */

import { randomBytes } from "node:crypto";
import { evaluateJob, getEvaluateSettings } from "./evaluate.mjs";
import { generateTailoredCv } from "./tailored-cv.mjs";
import { draftCoverLetter } from "./cover.mjs";
import { autoFilterInbox } from "./auto-filter.mjs";
import { KNOWN_KINDS, capabilitiesFor } from "./worker-capabilities.mjs";
import { fencingReport } from "./cli-fencing.mjs";

/** @type {Map<string, object>} */
const workers = new Map();

function newId() {
  return randomBytes(6).toString("hex");
}

function nowIso() {
  return new Date().toISOString();
}

function listSnapshot() {
  return [...workers.values()].map((w) => ({
    id: w.id,
    kind: w.kind,
    status: w.status,
    phase: w.phase ?? null,
    jobId: w.jobId ?? null,
    startedAt: w.startedAt,
    finishedAt: w.finishedAt ?? null,
    error: w.error ?? null,
    result: w.result ?? null,
    log: w.log.slice(-80),
  }));
}

/**
 * @param {{ kind: string, jobId?: number, provider?: string, urls?: string[], force?: boolean }} input
 * @param {{ onEvent?: (type: string, data: object) => void }} [opts]
 */
export async function startWorker(input = {}, opts = {}) {
  const kind = String(input.kind || "").trim();
  if (!KNOWN_KINDS.includes(kind)) {
    const err = new Error(`Unknown worker kind "${kind}". Use: ${KNOWN_KINDS.join(", ")}`);
    err.status = 400;
    throw err;
  }

  const id = newId();
  const caps = capabilitiesFor(kind);
  const provider = input.provider || getEvaluateSettings().provider || "chatgpt";
  const fence = fencingReport({
    cliId: provider === "codex" ? "codex" : "chatgpt",
    cliName: provider === "codex" ? "Codex" : "ChatGPT",
    capabilities: caps,
  });

  const worker = {
    id,
    kind,
    status: "running",
    phase: "starting",
    jobId: input.jobId ?? null,
    startedAt: nowIso(),
    finishedAt: null,
    error: null,
    result: null,
    log: [],
    aborted: false,
  };
  workers.set(id, worker);

  const push = (stream, line) => {
    const entry = { ts: nowIso(), stream, line: String(line) };
    worker.log.push(entry);
    opts.onEvent?.("log", entry);
  };

  const emitStatus = (phase, extra = {}) => {
    worker.phase = phase;
    opts.onEvent?.("status", { id, kind, phase, ...extra });
  };

  if (fence.notice) push("stderr", fence.notice);
  emitStatus("starting", { capabilities: caps });

  const run = async () => {
    try {
      let result;
      if (kind === "evaluate") {
        result = await evaluateJob({
          jobId: input.jobId,
          jdText: input.jdText,
          provider: input.provider,
          onLine: (stream, line) => push(stream, line),
          onStatus: (phase, extra) => emitStatus(phase, extra),
        });
      } else if (kind === "pdf") {
        result = await generateTailoredCv({
          jobId: input.jobId,
          evaluationId: input.evaluationId,
          provider: input.provider,
          onLine: (stream, line) => push(stream, line),
        });
      } else if (kind === "cover") {
        result = await draftCoverLetter({
          jobId: input.jobId,
          evaluationId: input.evaluationId,
          provider: input.provider,
          onLine: (stream, line) => push(stream, line),
        });
      } else if (kind === "auto-filter" || kind === "triage") {
        result = await autoFilterInbox({
          urls: input.urls,
          limit: input.limit,
          apply: input.apply === true,
          provider: input.provider,
          onLine: (stream, line) => push(stream, line),
        });
      }
      if (worker.aborted) {
        worker.status = "cancelled";
      } else {
        worker.status = "done";
        worker.phase = "done";
        worker.result = result;
      }
    } catch (err) {
      worker.status = "error";
      worker.phase = "error";
      worker.error = err?.message || String(err);
      opts.onEvent?.("error", { message: worker.error, code: err?.code });
    } finally {
      worker.finishedAt = nowIso();
      opts.onEvent?.("done", {
        id,
        kind,
        status: worker.status,
        phase: worker.phase,
        result: worker.result,
        error: worker.error,
      });
      // Keep finished workers briefly for polling, then prune.
      setTimeout(() => {
        if (workers.get(id)?.status !== "running") workers.delete(id);
      }, 10 * 60 * 1000).unref?.();
    }
  };

  // Fire and forget; caller can await via waitForWorker or stream events.
  const promise = run();
  worker.promise = promise;
  return { id, kind, capabilities: caps, fencing: fence };
}

export function listWorkers() {
  return { workers: listSnapshot() };
}

/**
 * Running workers for Activity → Running now (single-job evaluate, etc.).
 * @param {string} [kind] optional kind filter
 * @returns {Array<{ id: string, kind: string, jobId: number | null, startedAt: string, phase: string | null }>}
 */
export function listRunningWorkers(kind) {
  const want = kind ? String(kind) : null;
  return [...workers.values()]
    .filter(
      (w) =>
        w.status === "running" && (!want || w.kind === want),
    )
    .map((w) => ({
      id: w.id,
      kind: w.kind,
      jobId: w.jobId ?? null,
      startedAt: w.startedAt,
      phase: w.phase ?? null,
    }));
}

/** @param {{ id?: string, kind?: string, status?: string, phase?: string, jobId?: number | null, startedAt?: string }} partial */
export function __testRegisterWorker(partial = {}) {
  const id = partial.id || newId();
  workers.set(id, {
    id,
    kind: partial.kind || "evaluate",
    status: partial.status || "running",
    phase: partial.phase || "running",
    jobId: partial.jobId ?? null,
    startedAt: partial.startedAt || nowIso(),
    finishedAt: null,
    error: null,
    result: null,
    log: [],
    aborted: false,
  });
  return id;
}

export function __testClearWorkers() {
  workers.clear();
}

export function getWorker(id) {
  const w = workers.get(id);
  if (!w) return null;
  return listSnapshot().find((x) => x.id === id) || null;
}

export function cancelWorker(id) {
  const w = workers.get(id);
  if (!w) throw Object.assign(new Error("Worker not found"), { status: 404 });
  if (w.status !== "running") return getWorker(id);
  w.aborted = true;
  w.status = "cancelled";
  w.finishedAt = nowIso();
  return getWorker(id);
}

export async function waitForWorker(id) {
  const w = workers.get(id);
  if (!w) throw Object.assign(new Error("Worker not found"), { status: 404 });
  await w.promise;
  return getWorker(id);
}

/**
 * Run a worker to completion while forwarding SSE-style events.
 */
export async function runWorkerStream(input, writeEvent) {
  const started = await startWorker(input, {
    onEvent: (type, data) => writeEvent?.(type, data),
  });
  const final = await waitForWorker(started.id);
  return final;
}
