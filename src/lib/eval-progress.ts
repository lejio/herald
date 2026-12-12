/** Evaluation phase / timeline helpers (shared by session store + UI). */

export const EVAL_PHASES = [
  "preparing",
  "running",
  "parsing",
  "saving",
  "done",
] as const;

export type EvalPhase = (typeof EVAL_PHASES)[number] | "starting" | "error" | string;

export type EvalTimelineEvent = {
  id: string;
  kind: "phase" | "info" | "error" | "result";
  label: string;
  detail?: string;
  at: string;
};

export function phaseLabel(phase: EvalPhase | null | undefined): string {
  switch (phase) {
    case "starting":
      return "Starting";
    case "preparing":
      return "Preparing";
    case "running":
      return "Running model";
    case "parsing":
      return "Parsing report";
    case "saving":
      return "Saving";
    case "done":
      return "Done";
    case "error":
      return "Failed";
    default:
      return phase ? String(phase) : "Queued";
  }
}

/** Progress 0–100 from the current phase. */
export function phaseProgress(phase: EvalPhase | null | undefined): number {
  switch (phase) {
    case "starting":
      return 5;
    case "preparing":
      return 15;
    case "running":
      return 45;
    case "parsing":
      return 75;
    case "saving":
      return 90;
    case "done":
      return 100;
    case "error":
      return 100;
    default:
      return 0;
  }
}

export function phaseIndex(phase: EvalPhase | null | undefined): number {
  const normalized =
    phase === "starting" ? "preparing" : phase === "error" ? "done" : phase;
  const idx = EVAL_PHASES.indexOf(
    normalized as (typeof EVAL_PHASES)[number],
  );
  return idx >= 0 ? idx : -1;
}

export function isTerminalPhase(phase: EvalPhase | null | undefined): boolean {
  return phase === "done" || phase === "error";
}

/** Meaningful log lines that belong on the timeline (not raw model dump). */
export function isTimelineLogLine(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/^Moved job to Evaluate stage/i.test(t)) return true;
  if (/^Could not move to evaluate/i.test(t)) return true;
  if (/^Score:/i.test(t)) return true;
  if (/fencing|capability|notice/i.test(t) && t.length < 160) return true;
  return false;
}

export function timelineEventFromPhase(
  phase: EvalPhase,
  at = new Date().toISOString(),
  extra?: { provider?: string; score?: number | null; action?: string | null },
): EvalTimelineEvent {
  let detail: string | undefined;
  if (phase === "running" && extra?.provider) {
    detail = `Provider: ${extra.provider}`;
  }
  if (phase === "done" && (extra?.score != null || extra?.action)) {
    detail = [
      extra.score != null ? `Score ${extra.score}/5` : null,
      extra.action || null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
  return {
    id: `phase-${phase}-${at}`,
    kind: phase === "error" ? "error" : "phase",
    label: phaseLabel(phase),
    detail,
    at,
  };
}

export function timelineEventFromLog(
  line: string,
  at = new Date().toISOString(),
  stream: string = "stdout",
): EvalTimelineEvent | null {
  if (!isTimelineLogLine(line)) return null;
  return {
    id: `log-${at}-${line.slice(0, 40)}`,
    kind: stream === "stderr" ? "error" : "info",
    label: line.trim(),
    at,
  };
}
