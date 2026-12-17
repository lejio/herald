import { useState, type Ref } from "react";
import { ChevronDown, ChevronRight, Loader2, RefreshCw, X } from "lucide-react";
import type {
  InboxJob,
  JobDetail,
  JobDetailBlock,
  JobDetailFacts,
  JobDetailSection,
  JobEvaluation,
  JobStatus,
} from "../api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { EvalProgress } from "@/components/EvalProgress";
import { Kbd } from "@/components/Kbd";
import { Button } from "@/components/ui/button";
import type { EvalSession } from "@/lib/eval-session";

export const JOB_ACTION_META: Record<
  JobStatus,
  { label: string; kbd: string }
> = {
  evaluate: { label: "To evaluate", kbd: "V" },
  ready: { label: "Filtered", kbd: "Y" },
  applied: { label: "Mark applied", kbd: "⇧A" },
  interview: { label: "Interview", kbd: "I" },
  rejected: { label: "Reject", kbd: "R" },
  accepted: { label: "Accept", kbd: "C" },
  skip: { label: "Skip", kbd: "X" },
  inbox: { label: "Inbox", kbd: "B" },
};

/** @deprecated Prefer JOB_ACTION_META + nextStatusesForJob */
export const JOB_ACTIONS: { status: JobStatus; label: string; kbd: string }[] =
  (
    Object.entries(JOB_ACTION_META) as [
      JobStatus,
      { label: string; kbd: string },
    ][]
  ).map(([status, meta]) => ({ status, ...meta }));

/** Forward-pipeline status moves. Evaluate is folded into Inbox. Skip is separate. */
const NEXT_STATUSES: Record<JobStatus, JobStatus[]> = {
  inbox: ["ready"],
  evaluate: ["ready"],
  ready: ["applied"],
  applied: ["interview", "rejected"],
  interview: ["accepted", "rejected"],
  rejected: ["inbox"],
  accepted: ["inbox"],
  skip: ["inbox"],
};

const EVAL_AI_STATUSES: JobStatus[] = ["inbox", "evaluate", "ready"];
const TAILOR_COVER_STATUSES: JobStatus[] = [
  "inbox",
  "evaluate",
  "ready",
  "applied",
];
const APPLY_STATUSES: JobStatus[] = ["inbox", "evaluate", "ready"];

export function nextStatusesForJob(status?: JobStatus | null): JobStatus[] {
  const current = status ?? "inbox";
  const next = [...(NEXT_STATUSES[current] ?? [])];
  if (current !== "skip") next.push("skip");
  return next;
}

export function canRunEvaluateAi(status?: JobStatus | null): boolean {
  return EVAL_AI_STATUSES.includes(status ?? "inbox");
}

export function canShowApply(status?: JobStatus | null): boolean {
  return APPLY_STATUSES.includes(status ?? "inbox");
}

export function canShowTailorCover(status?: JobStatus | null): boolean {
  return TAILOR_COVER_STATUSES.includes(status ?? "inbox");
}

export function JobActions({
  job,
  busy,
  onSetStatus,
  onEvaluate,
  onRemove,
  onApply,
  onTailoredCv,
  onCover,
}: {
  job: InboxJob;
  busy: boolean;
  onSetStatus: (status: JobStatus) => void;
  onEvaluate: () => void;
  onRemove: () => void;
  /** Opens the focused apply view. */
  onApply?: () => void;
  onTailoredCv?: () => void;
  onCover?: () => void;
}) {
  const status = job.status ?? "inbox";
  const statusMoves = nextStatusesForJob(status);
  const showApply = Boolean(onApply) && canShowApply(status);
  const showEvaluate = canRunEvaluateAi(status);
  const showTailorCover = canShowTailorCover(status);

  return (
    <div className="flex flex-wrap gap-1">
      {showApply ? (
        <Button
          type="button"
          size="xs"
          variant="default"
          disabled={busy}
          onClick={onApply}
          className="gap-1"
          data-tour="pipeline-apply"
        >
          Apply
          <Kbd className="h-4 min-w-4 border-primary-foreground/25 bg-primary-foreground/10 text-primary-foreground">
            A
          </Kbd>
        </Button>
      ) : null}
      {statusMoves.map((next) => {
        const meta = JOB_ACTION_META[next];
        return (
          <Button
            key={next}
            type="button"
            size="xs"
            variant="outline"
            disabled={busy}
            onClick={() => onSetStatus(next)}
            className="gap-1"
          >
            {meta.label}
            <Kbd className="h-4 min-w-4">{meta.kbd}</Kbd>
          </Button>
        );
      })}
      {showEvaluate ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={onEvaluate}
          className="gap-1"
        >
          {job.evaluationId ? "Re-evaluate" : "Evaluate"}
          <Kbd className="h-4 min-w-4">E</Kbd>
        </Button>
      ) : null}
      {showTailorCover && onTailoredCv ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={onTailoredCv}
          className="gap-1"
        >
          {job.tailoredCvId ? "Re-tailor CV" : "Tailor CV"}
        </Button>
      ) : null}
      {showTailorCover && onCover ? (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={busy}
          onClick={onCover}
          className="gap-1"
        >
          {job.hasCover ? "Re-draft cover" : "Draft cover"}
        </Button>
      ) : null}
      <Button
        type="button"
        size="xs"
        variant="destructive"
        disabled={busy}
        onClick={onRemove}
      >
        Remove
      </Button>
    </div>
  );
}

function yearsRangeLabel(y: { min: number; max: number }): string {
  return y.min === y.max ? `${y.min}+` : `${y.min}–${y.max}`;
}

function fitMetaLine(summary: NonNullable<JobEvaluation["summary"]>): string | null {
  const parts: string[] = [];
  if (summary.yearsCandidate != null) {
    const vs = summary.yearsRequired
      ? ` vs ${yearsRangeLabel(summary.yearsRequired)}`
      : "";
    parts.push(`YOE ${summary.yearsCandidate}${vs}`);
  } else if (summary.yearsRequired) {
    parts.push(`YOE required ${yearsRangeLabel(summary.yearsRequired)}`);
  }
  if (summary.technicality) {
    const fit = summary.technicalityFit ? ` (${summary.technicalityFit})` : "";
    parts.push(`technicality ${summary.technicality}${fit}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

function EvaluationCard({ evaluation }: { evaluation: JobEvaluation }) {
  const strengths = evaluation.summary?.strengths?.slice(0, 3) ?? [];
  const gaps = evaluation.summary?.softGaps?.slice(0, 3) ?? [];
  const meta = evaluation.summary ? fitMetaLine(evaluation.summary) : null;
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/20 p-2.5">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="font-mono text-sm tabular-nums">
          {evaluation.score != null ? `${evaluation.score}/5` : "—/5"}
        </span>
        {evaluation.band?.label ? (
          <span className="text-xs font-medium text-foreground">
            {evaluation.band.label}
          </span>
        ) : null}
        {evaluation.action ? (
          <span className="text-[11px] text-muted-foreground">
            → {evaluation.action}
          </span>
        ) : null}
      </div>
      {meta ? (
        <p className="text-[11px] leading-snug text-muted-foreground">{meta}</p>
      ) : null}
      {evaluation.verdict ? (
        <p className="text-[12px] leading-snug text-muted-foreground">
          {evaluation.verdict}
        </p>
      ) : null}
      {strengths.length ? (
        <ul className="space-y-0.5 text-[11px] text-muted-foreground">
          {strengths.map((s) => (
            <li key={s}>+ {s}</li>
          ))}
        </ul>
      ) : null}
      {gaps.length ? (
        <ul className="space-y-0.5 text-[11px] text-muted-foreground">
          {gaps.map((s) => (
            <li key={s}>− {s}</li>
          ))}
        </ul>
      ) : null}
      {evaluation.reportMd ? (
        <details className="text-[11px]">
          <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
            Full report
          </summary>
          <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-relaxed">
            {evaluation.reportMd}
          </pre>
        </details>
      ) : null}
    </div>
  );
}

const WORKPLACE_LABELS: Record<NonNullable<JobDetailFacts["workplace"]>, string> = {
  remote: "Remote",
  hybrid: "Hybrid",
  onsite: "On-site",
};

function yearsLabel(y: { min: number; max: number }): string {
  return y.min === y.max ? `${y.min}+ yrs exp` : `${y.min}–${y.max}+ yrs exp`;
}

/** Chips for the header: stored job fields first, then parsed facts (deduped). */
export function buildChips(job: InboxJob, facts?: JobDetailFacts): string[] {
  const chips: string[] = [];
  const seen = new Set<string>();
  const add = (v?: string | null) => {
    const s = (v || "").trim();
    if (!s) return;
    const key = s.toLowerCase();
    // Skip chips already covered by a longer/equal existing chip.
    for (const existing of seen) {
      if (existing.includes(key) || key.includes(existing)) return;
    }
    seen.add(key);
    chips.push(s);
  };
  add(job.location);
  if (facts?.workplace) add(WORKPLACE_LABELS[facts.workplace]);
  add(job.compensation);
  if (!job.compensation) for (const c of facts?.compensation ?? []) add(c);
  add(facts?.employmentType);
  if (facts?.yearsExperience) add(yearsLabel(facts.yearsExperience));
  add(job.postedAt);
  return chips;
}

function Blocks({ blocks }: { blocks: JobDetailBlock[] }) {
  return (
    <div className="space-y-2">
      {blocks.map((b, i) => {
        if (b.type === "ul") {
          return (
            <ul
              key={i}
              className="list-disc space-y-1 pl-4 text-[13px] leading-relaxed marker:text-muted-foreground"
            >
              {b.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          );
        }
        if (b.type === "h") {
          return (
            <h4 key={i} className="pt-1 text-xs font-medium text-foreground">
              {b.text}
            </h4>
          );
        }
        return (
          <p key={i} className="text-[13px] leading-relaxed">
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

function Section({
  section,
  open,
  onToggle,
}: {
  section: JobDetailSection;
  open: boolean;
  onToggle: () => void;
}) {
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <section className="border-t border-border pt-2 first:border-t-0 first:pt-0">
      <button
        type="button"
        className="flex w-full items-center gap-1 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground"
        aria-expanded={open}
        onClick={onToggle}
      >
        <Icon className="size-3" aria-hidden />
        {section.title}
      </button>
      {open ? (
        <div className="mt-1.5">
          <Blocks blocks={section.blocks} />
        </div>
      ) : null}
    </section>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading job description">
      {[90, 100, 75, 95, 60, 85].map((w, i) => (
        <div
          key={i}
          className="h-3 animate-pulse rounded bg-muted"
          style={{ width: `${w}%` }}
        />
      ))}
    </div>
  );
}

function ago(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "just now";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function JobDetailPanel({
  job,
  detail,
  loading,
  error,
  busy,
  evalLog,
  evalSession,
  evaluation,
  workerHint,
  scrollRef,
  onClose,
  onRefresh,
  onOpenCompany,
  onSetStatus,
  onEvaluate,
  onRemove,
  onApply,
  onTailoredCv,
  onCover,
}: {
  job: InboxJob;
  detail: JobDetail | null;
  loading: boolean;
  error: string | null;
  busy: boolean;
  evalLog?: string;
  evalSession?: EvalSession | null;
  evaluation?: JobEvaluation | null;
  workerHint?: string | null;
  scrollRef?: Ref<HTMLDivElement>;
  onClose: () => void;
  onRefresh: () => void;
  onOpenCompany?: (name: string) => void;
  onSetStatus: (status: JobStatus) => void;
  onEvaluate: () => void;
  onRemove: () => void;
  onApply?: () => void;
  onTailoredCv?: () => void;
  onCover?: () => void;
}) {
  // Section open/closed overrides; panel is keyed by job so this resets per job.
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const chips = buildChips(job, detail?.state === "ok" ? detail.facts : undefined);

  function openOriginal() {
    if (job.url) window.open(job.url, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="flex max-h-[calc(100vh-1.5rem)] flex-col lg:h-full lg:max-h-none">
      <div className="space-y-2.5 border-b border-border p-3">
        <div className="flex items-start gap-2">
          <CompanyLogo name={job.company || "?"} size={22} />
          <div className="min-w-0 flex-1">
            <p className="text-sm leading-snug font-medium">{job.role}</p>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground hover:underline"
              onClick={() => onOpenCompany?.(job.company)}
            >
              {job.company}
            </button>
          </div>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onClose}
            className="gap-1"
            aria-label="Close details"
          >
            <X className="size-3" aria-hidden />
            <Kbd className="h-4 min-w-4">Esc</Kbd>
          </Button>
        </div>

        {chips.length ? (
          <ul className="flex flex-wrap gap-1" aria-label="Job facts">
            {chips.map((c) => (
              <li
                key={c}
                className="rounded border border-border bg-muted/30 px-1.5 py-0.5 text-[10px] text-muted-foreground"
              >
                {c}
              </li>
            ))}
          </ul>
        ) : null}

        <JobActions
          job={job}
          busy={busy}
          onSetStatus={onSetStatus}
          onEvaluate={onEvaluate}
          onRemove={onRemove}
          onApply={onApply}
          onTailoredCv={onTailoredCv}
          onCover={onCover}
        />
        {workerHint ? (
          <p className="text-[11px] text-muted-foreground" data-testid="worker-hint">
            {workerHint}
          </p>
        ) : null}
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-3"
        data-testid="job-detail-body"
      >
        {evalSession ? <EvalProgress session={evalSession} /> : null}
        {evaluation ? <EvaluationCard evaluation={evaluation} /> : null}
        {!evalSession && evalLog ? (
          <pre className="max-h-40 overflow-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap">
            {evalLog}
          </pre>
        ) : null}

        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        {loading && !detail ? <Skeleton /> : null}

        {detail?.state === "closed" ? (
          <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
            <p className="font-medium">This posting appears to be closed.</p>
            {detail.evidence ? (
              <p className="mt-0.5 text-muted-foreground">{detail.evidence}</p>
            ) : null}
          </div>
        ) : null}

        {detail?.state === "miss" ? (
          <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
            <p className="font-medium">
              Couldn&apos;t load the description automatically.
            </p>
            <p className="mt-0.5 text-muted-foreground">
              This portal may not expose it. Open the original posting instead.
            </p>
          </div>
        ) : null}

        {detail?.state === "ok"
          ? detail.sections.map((s) => (
              <Section
                key={s.id}
                section={s}
                open={overrides[s.id] ?? !s.collapsed}
                onToggle={() =>
                  setOverrides((prev) => ({
                    ...prev,
                    [s.id]: !(prev[s.id] ?? !s.collapsed),
                  }))
                }
              />
            ))
          : null}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-3 py-2 text-[10px] text-muted-foreground">
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={openOriginal}
          className="gap-1"
        >
          Open original
          <Kbd className="h-4 min-w-4">O</Kbd>
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          onClick={onRefresh}
          disabled={loading}
          className="gap-1"
        >
          {loading ? (
            <Loader2 className="size-3 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="size-3" aria-hidden />
          )}
          {detail?.state === "miss" ? "Retry" : "Refetch"}
        </Button>
        {detail ? <span>Fetched {ago(detail.fetchedAt)}</span> : null}
        <span className="ml-auto">
          <Kbd className="h-4 min-w-4">PgUp</Kbd>{" "}
          <Kbd className="h-4 min-w-4">PgDn</Kbd> scroll
        </span>
      </div>
    </div>
  );
}
