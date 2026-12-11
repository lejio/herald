import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  FileText,
  Loader2,
  PartyPopper,
  Send,
  Sparkles,
  TriangleAlert,
} from "lucide-react";
import type { ApplyField, CvInfo, InboxJob, UserProfile } from "@/api";
import { FieldControl } from "@/components/apply/FieldControl";
import { CvDropzone } from "@/components/profile/CvLibrary";
import { Button } from "@/components/ui/button";
import { selectClass } from "@/components/form-kit";
import { hasValue, type ApplyState } from "@/components/apply/useApplySession";
import { openExternal } from "@/lib/native";
import { cn } from "@/lib/utils";
import { matchProfileValue } from "../../../shared/apply-core.mjs";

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
};

function ProgressBar({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden>
      <motion.div
        className="h-full rounded-full bg-primary"
        initial={false}
        animate={{ width: `${pct}%` }}
        transition={{ type: "spring", stiffness: 160, damping: 24 }}
      />
    </div>
  );
}

export function ApplyRail(props: ApplyRailProps) {
  const { job, state, profile, cvs, cvId, onCvChange, onCvsChange, confirming, setConfirming } = props;
  const {
    session, starting, error, info, busy, current, fields, navigable, missingRequired, position,
    step, goTo, fillFromProfile, submit, attachCv,
  } = state;
  const [listOpen, setListOpen] = useState(false);

  const cv = cvs?.find((c) => c.id === cvId) ?? cvs?.find((c) => c.isDefault) ?? cvs?.[0];
  const currentField: ApplyField | undefined = fields.find((f) => f.index === current);
  const result = session?.submitResult ?? null;
  const submitted = session?.status === "submitted";

  const requiredAll = fields.filter((f) => f.required && !f.unsupported);
  const requiredDone = requiredAll.filter(hasValue).length;
  const progressTotal = requiredAll.length || navigable.length;
  const progressDone = requiredAll.length ? requiredDone : navigable.filter(hasValue).length;

  const fillable = useMemo(() => {
    if (!profile) return 0;
    return fields.filter((f) => !hasValue(f) && !f.unsupported && matchProfileValue(f, profile as never)).length;
  }, [fields, profile]);

  const answers = (profile?.answers ?? []).filter((a) => a.answer.trim());
  const showAnswers =
    currentField && (currentField.kind === "textarea" || currentField.kind === "text") && answers.length > 0;

  const noForm = session?.status === "no_form" || session?.status === "error";

  if (submitted || (result && result.outcome !== "blocked")) {
    return <SuccessCard {...props} />;
  }

  return (
    <div className="flex h-full min-h-0 flex-col" data-tour="apply-rail">
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4" data-testid="apply-body">
        <div className="space-y-2">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-medium text-foreground">
              {fields.length ? "Fill in the form" : "Opening the application"}
            </span>
            <span className="tabular-nums text-muted-foreground">
              {fields.length
                ? missingRequired.length
                  ? `${missingRequired.length} required left`
                  : "Ready to review"
                : ""}
            </span>
          </div>
          <ProgressBar done={progressDone} total={progressTotal} />
        </div>

        {starting ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Opening the application…
          </p>
        ) : null}
        {error ? (
          <p className="rounded-xl bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {info ? (
          <p className="rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground" role="status">
            {info}
          </p>
        ) : null}
        {session?.notice ? (
          <p className="text-xs text-muted-foreground" role="status">
            {session.notice}
          </p>
        ) : null}
        {noForm ? (
          <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
            <p className="font-medium">
              {session?.status === "error" ? "Couldn't open the page." : "No application form found."}
            </p>
            {session?.message ? <p className="mt-0.5 text-muted-foreground">{session.message}</p> : null}
            <p className="mt-1 text-muted-foreground">
              Some postings send you to another site first. Sign in or click through in the page,
              then it will pick up the form.
            </p>
          </div>
        ) : null}
        {session?.embedded && fields.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            Fill fields here or in the page. Both stay in sync. Sign in or solve any CAPTCHA in the
            page itself.
          </p>
        ) : null}

        {fields.length > 0 ? (
          <>
            <div className="rounded-2xl border border-border bg-card p-3.5" data-tour="apply-autofill">
              <div className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <Sparkles className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Autofill from your profile</p>
                  <p className="text-xs text-muted-foreground">
                    {fillable
                      ? `I can fill ${fillable} empty field${fillable === 1 ? "" : "s"}. You review everything.`
                      : "Fills empty fields it recognizes. Never overwrites."}
                  </p>
                </div>
                <Button size="sm" onClick={fillFromProfile} disabled={busy}>
                  Fill
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-3.5" data-tour="apply-cv">
              <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                <FileText className="size-4 text-muted-foreground" /> CV to attach
              </div>
              {cvs && cvs.length > 0 ? (
                <select
                  aria-label="CV to attach"
                  className={selectClass}
                  value={cv?.id ?? ""}
                  onChange={(e) => onCvChange(e.target.value)}
                >
                  {cvs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                      {c.isDefault ? " (default)" : ""}
                    </option>
                  ))}
                </select>
              ) : (
                <CvDropzone
                  compact
                  label="Add a CV to attach"
                  onUploaded={(_c, all) => {
                    onCvsChange(all);
                    if (all[0]) onCvChange(all[0].id);
                  }}
                />
              )}
            </div>

            {currentField ? (
              <motion.div
                key={currentField.index}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16 }}
                className="rounded-2xl border border-primary/40 bg-card p-4 shadow-[0_8px_30px_-12px_var(--glow)]"
                data-tour="apply-next"
              >
                <div className="mb-3 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    {position >= 0 ? `Field ${position + 1} of ${navigable.length}` : `${navigable.length} fields`}
                  </span>
                  <span className="flex items-center gap-1">
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      disabled={busy || position <= 0}
                      onClick={() => step(-1)}
                      aria-label="Previous field"
                    >
                      <ArrowLeft />
                    </Button>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="outline"
                      disabled={busy || (position !== -1 && position >= navigable.length - 1)}
                      onClick={() => step(1)}
                      aria-label="Next field"
                    >
                      <ArrowRight />
                    </Button>
                  </span>
                </div>
                <label
                  htmlFor={`apply-input-${currentField.index}`}
                  className="mb-2 block text-sm font-semibold leading-snug"
                >
                  {currentField.label || currentField.name || "Field"}
                  {currentField.required ? (
                    <span className="ml-1 text-destructive" aria-label="required">
                      *
                    </span>
                  ) : null}
                </label>
                <FieldControl
                  f={currentField}
                  state={state}
                  id={`apply-input-${currentField.index}`}
                  cvLabel={cv?.label}
                  onAttach={(f) => attachCv(f, cv?.id, cv?.label)}
                />
                {showAnswers ? (
                  <div className="mt-3 space-y-1.5">
                    <p className="text-xs text-muted-foreground">Insert a saved answer</p>
                    <div className="flex flex-wrap gap-1.5">
                      {answers.slice(0, 5).map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className="max-w-full truncate rounded-full border border-input px-3 py-1 text-xs hover:bg-muted"
                          onClick={() => state.commitValue(currentField, a.answer)}
                        >
                          {a.question || a.answer.slice(0, 30)}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </motion.div>
            ) : null}

            <div>
              <button
                type="button"
                onClick={() => setListOpen((o) => !o)}
                aria-expanded={listOpen}
                className="flex w-full items-center justify-between rounded-xl px-1 py-1 text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                All fields ({fields.length})
                <ChevronDown className={cn("size-4 transition-transform", listOpen && "rotate-180")} />
              </button>
              {listOpen ? (
                <ul className="mt-1 space-y-1" aria-label="Application fields">
                  {fields.map((f) => {
                    const active = f.index === current;
                    const done = hasValue(f);
                    return (
                      <li key={`${f.index}-${f.name}`}>
                        <button
                          type="button"
                          disabled={f.unsupported}
                          onClick={() => goTo(f.index)}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors disabled:opacity-50",
                            active ? "bg-accent text-accent-foreground" : "hover:bg-muted",
                          )}
                        >
                          <span
                            className={cn(
                              "flex size-4 shrink-0 items-center justify-center rounded-full border",
                              done ? "border-transparent bg-status-accepted text-white" : "border-input",
                            )}
                          >
                            {done ? <Check className="size-3" /> : null}
                          </span>
                          <span className="min-w-0 flex-1 truncate">{f.label || f.name || "Field"}</span>
                          {f.required && !done ? <span className="text-destructive">*</span> : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          </>
        ) : null}

        {result && result.outcome === "blocked" ? (
          <div role="status" className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-sm">
            <p className="flex items-center gap-1.5 font-medium">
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
        <p className="text-center text-[11px] text-muted-foreground">
          Nothing is sent until you confirm.
        </p>
      </div>
    </div>
  );
}

function SuccessCard({ job, state, marked, markBusy, onMarkApplied, onNext, onExit }: ApplyRailProps) {
  const result = state.session?.submitResult;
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
      </div>
      <div className="flex w-full max-w-xs flex-col gap-2">
        {marked ? (
          <p className="text-sm font-medium text-status-accepted">Marked as applied</p>
        ) : (
          <Button size="lg" disabled={markBusy} onClick={onMarkApplied}>
            {markBusy ? <Loader2 className="animate-spin" /> : <Check />}
            Mark as applied
          </Button>
        )}
        {onNext ? (
          <Button size="lg" variant={marked ? "default" : "outline"} onClick={onNext}>
            Next job in queue
            <ArrowRight />
          </Button>
        ) : null}
        <Button variant="ghost" onClick={onExit}>
          Back to pipeline
        </Button>
      </div>
    </div>
  );
}
