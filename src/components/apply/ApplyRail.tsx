import { AnimatePresence, motion } from "motion/react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ExternalLink,
  Loader2,
  PartyPopper,
  Send,
  TriangleAlert,
} from "lucide-react";
import type { CvInfo, InboxJob, UserProfile } from "@/api";
import { ApplyActions } from "@/components/apply/ApplyActions";
import { FieldControl } from "@/components/apply/FieldControl";
import { Button } from "@/components/ui/button";
import { hasValue, type ApplyState } from "@/components/apply/useApplySession";
import { openExternal } from "@/lib/native";
import { cn } from "@/lib/utils";

export type ApplyRailProps = {
  job: InboxJob;
  state: ApplyState;
  profile: UserProfile | null;
  cvs: CvInfo[] | null;
  cvId: string | undefined;
  onCvChange: (id: string) => void;
  onCvsChange: (cvs: CvInfo[]) => void;
  confirming: boolean;
  setConfirming: (v: boolean) => void;
  marked: boolean;
  markBusy: boolean;
  onMarkApplied: () => void;
  onNext?: () => void;
  onExit: () => void;
  /** When set, Mark as applied advances to the next job in the Focused Apply run. */
  focusedRun?: { current: number; total: number; isLast: boolean } | null;
};

export function ApplyRail(props: ApplyRailProps) {
  const { job, state, cvs, cvId, onCvChange, onCvsChange, confirming, setConfirming } = props;
  const {
    session, starting, error, info, busy, current, fields, fillIssues, canUpload,
    missingRequired, fillAll, submit, attachCv,
  } = state;

  const cv = cvs?.find((c) => c.id === cvId) ?? cvs?.find((c) => c.isDefault) ?? cvs?.[0];
  const result = session?.submitResult ?? null;
  const submitted = session?.status === "submitted";
  const noForm = session?.status === "no_form" || session?.status === "error";

  if (submitted || (result && result.outcome !== "blocked")) {
    return <SuccessCard {...props} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-tour="apply-rail">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain p-4" data-testid="apply-body">
        {starting ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Opening…
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {info ? (
          <p className="text-sm text-muted-foreground" role="status">
            {info}
          </p>
        ) : null}
        {session?.notice ? (
          <p className="text-xs text-muted-foreground" role="status">
            {session.notice}
          </p>
        ) : null}
        {noForm ? (
          <div className="text-sm">
            <p className="font-medium">
              {session?.status === "error" ? "Couldn't open the page." : "No application form found."}
            </p>
            {session?.message ? <p className="mt-0.5 text-muted-foreground">{session.message}</p> : null}
            <p className="mt-1 text-muted-foreground">
              Sign in or click through in the page, then the form will appear here.
            </p>
          </div>
        ) : null}

        {fields.length > 0 ? (
          <>
            <ApplyActions
              canUpload={canUpload}
              busy={busy}
              disabled={busy || fields.length === 0}
              onFill={() => fillAll({ jobId: job.id, cvId: cv?.id })}
              cvs={cvs}
              cvId={cv?.id}
              onCvChange={onCvChange}
              onCvsChange={onCvsChange}
            />

            {fillIssues.length > 0 ? (
              <div className="text-sm" role="status">
                <p className="flex items-center gap-1.5 font-medium text-amber-800 dark:text-amber-300">
                  <TriangleAlert className="size-4" /> Check these
                </p>
                <ul className="mt-1 list-inside list-disc text-xs text-muted-foreground">
                  {fillIssues.slice(0, 8).map((issue, i) => (
                    <li key={`${issue.code}-${issue.field}-${i}`}>{issue.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            <ul className="space-y-3" aria-label="Application fields">
              {fields.map((f) => {
                const active = f.index === current;
                const done = hasValue(f);
                return (
                  <li
                    key={`${f.index}-${f.name}`}
                    className={cn(
                      "space-y-1.5 rounded-xl px-1 py-1",
                      active && "bg-accent/40",
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "flex size-4 shrink-0 items-center justify-center rounded-full border",
                          done ? "border-transparent bg-status-accepted text-white" : "border-input",
                        )}
                        aria-hidden
                      >
                        {done ? <Check className="size-3" /> : null}
                      </span>
                      <label
                        htmlFor={`apply-input-${f.index}`}
                        className="min-w-0 flex-1 truncate text-sm font-medium leading-snug"
                      >
                        {f.label || f.name || "Field"}
                        {f.required ? (
                          <span className="ml-1 text-destructive" aria-label="required">
                            *
                          </span>
                        ) : null}
                      </label>
                    </div>
                    <FieldControl
                      f={f}
                      state={state}
                      id={`apply-input-${f.index}`}
                      onAttach={(field) => attachCv(field, cv?.id, cv?.label)}
                    />
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}

        {result && result.outcome === "blocked" ? (
          <div role="status" className="text-sm">
            <p className="flex items-center gap-1.5 font-medium text-destructive">
              <TriangleAlert className="size-4" /> Not submitted
            </p>
            <p className="mt-0.5 text-muted-foreground">{result.message}</p>
          </div>
        ) : null}
      </div>

      <div className="space-y-2 border-t border-border bg-card/60 p-4" data-tour="apply-submit">
        <AnimatePresence initial={false}>
          {confirming ? (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              role="alertdialog"
              aria-label="Confirm submission"
              className="overflow-hidden"
            >
              <div className="space-y-3 rounded-xl border border-border bg-muted/40 p-3 text-sm">
                <p>
                  Submit this application to <strong>{job.company || "the employer"}</strong>? This
                  sends it for real.
                  {missingRequired.length
                    ? ` ${missingRequired.length} required field${missingRequired.length === 1 ? " is" : "s are"} still empty.`
                    : ""}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirming(false);
                      submit();
                    }}
                  >
                    Confirm submit
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setConfirming(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="lg"
            className="flex-1"
            disabled={busy || confirming || submitted || !session || !session.submitLabel || fields.length === 0}
            onClick={() => setConfirming(true)}
          >
            {busy ? <Loader2 className="animate-spin" /> : <Send />}
            Submit application
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => job.url && void openExternal(job.url)}
          >
            <ExternalLink />
            Open original
          </Button>
        </div>
      </div>
    </div>
  );
}

function SuccessCard({
  job,
  state,
  marked,
  markBusy,
  onMarkApplied,
  onNext,
  onExit,
  focusedRun,
}: ApplyRailProps) {
  const result = state.session?.submitResult;
  const inRun = Boolean(focusedRun);
  const markLabel = inRun
    ? focusedRun!.isLast
      ? "Mark as applied · finish run"
      : `Mark as applied · next (${focusedRun!.current}/${focusedRun!.total})`
    : "Mark as applied";
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center" role="status">
      <motion.div
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 16 }}
        className="flex size-16 items-center justify-center rounded-full bg-status-accepted/15 text-status-accepted"
      >
        {marked ? <PartyPopper className="size-8" /> : <CheckCircle2 className="size-8" />}
      </motion.div>
      <div>
        <h2 className="text-lg font-semibold">
          {result?.outcome === "submitted" ? "Application submitted" : "Submitted, unconfirmed"}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {result?.message || `Your application to ${job.company} was sent.`}
        </p>
        {inRun ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Focused Apply {focusedRun!.current} of {focusedRun!.total}
            {focusedRun!.isLast ? " · last in this run" : ""}
          </p>
        ) : null}
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        {marked && !inRun ? (
          <p className="text-sm font-medium text-status-accepted">Marked as applied</p>
        ) : (
          <Button size="lg" disabled={markBusy || marked} onClick={onMarkApplied}>
            {markBusy ? <Loader2 className="animate-spin" /> : <Check />}
            {markLabel}
            {inRun && !focusedRun!.isLast ? <ArrowRight /> : null}
          </Button>
        )}
        {onNext ? (
          <Button size="lg" variant={marked ? "default" : "outline"} onClick={onNext}>
            Next job in queue
            <ArrowRight />
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onExit}>
          {inRun ? "End Focused Apply" : "Back to pipeline"}
        </Button>
      </div>
    </div>
  );
}
