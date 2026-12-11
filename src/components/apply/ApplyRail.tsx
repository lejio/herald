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
  Wand2,
} from "lucide-react";
import { api, type ApplyField, type CvInfo, type InboxJob, type UserProfile } from "@/api";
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

function cvOption(c: CvInfo) {
  return (
    <option key={c.id} value={c.id}>
      {c.label}
      {c.isDefault ? " (default)" : ""}
    </option>
  );
}

type PlannedMap = Record<string, { value: string; needs_confirmation?: boolean }>;

export function ApplyRail(props: ApplyRailProps) {
  const { job, state, profile, cvs, cvId, onCvChange, onCvsChange, confirming, setConfirming } = props;
  const {
    session, starting, error, info, busy, current, fields, fillIssues, canUpload, navigable,
    missingRequired, position, step, goTo, fillFromProfile, submit, attachCv, applyPlannedAnswers,
    setDrafts, setInfo, setError,
  } = state;
  const [listOpen, setListOpen] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [planned, setPlanned] = useState<PlannedMap | null>(null);
  const [confirmNeeded, setConfirmNeeded] = useState<Set<number>>(new Set());

  const cv = cvs?.find((c) => c.id === cvId) ?? cvs?.find((c) => c.isDefault) ?? cvs?.[0];
  const currentField: ApplyField | undefined = fields.find((f) => f.index === current);
  const result = session?.submitResult ?? null;
  const submitted = session?.status === "submitted";
  const cvsLoading = cvs === null;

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

  const draftAnswers = async () => {
    if (!job.id) return;
    setPlanning(true);
    setError(null);
    try {
      const res = await api.planApplyAnswers({
        jobId: job.id,
        cvId: cv?.id,
        fields: fields.map((f) => ({
          index: f.index,
          kind: f.kind,
          label: f.label || f.name,
          required: f.required,
          options: f.options,
          value: f.value,
          filled: hasValue(f),
          combobox: f.combobox,
        })),
      });
      setPlanned(res.answers);
      const needs = new Set<number>();
      for (const [k, v] of Object.entries(res.answers)) {
        if (v.needs_confirmation) needs.add(Number(k));
      }
      setConfirmNeeded(needs);
      // Prefill rail drafts for text fields so the user can edit before Apply.
      setDrafts((d) => {
        const next = { ...d };
        for (const [k, v] of Object.entries(res.answers)) {
          const f = fields.find((x) => x.index === Number(k));
          if (!f || f.kind === "checkbox" || f.kind === "radio" || f.kind === "select") continue;
          next[Number(k)] = v.value;
        }
        return next;
      });
      const n = Object.keys(res.answers).length;
      setInfo(
        n
          ? `Drafted ${n} answer${n === 1 ? "" : "s"}. Review, then Apply drafts.`
          : "Nothing to draft for the empty fields.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPlanning(false);
    }
  };

  const applyDrafts = () => {
    if (!planned) return;
    // Merge any in-progress text edits from the rail drafts map.
    const merged: PlannedMap = { ...planned };
    for (const [k, v] of Object.entries(merged)) {
      const idx = Number(k);
      const f = fields.find((x) => x.index === idx);
      if (!f) continue;
      const draft = state.drafts[idx];
      if (draft != null && f.kind !== "checkbox" && f.kind !== "radio" && f.kind !== "select") {
        merged[k] = { ...v, value: draft };
      }
    }
    void applyPlannedAnswers(merged, { cvId: cv?.id }).then(() => {
      setPlanned(null);
      setConfirmNeeded(new Set());
    });
  };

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
                <Button size="sm" onClick={fillFromProfile} disabled={busy || planning}>
                  Fill
                </Button>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-card p-3.5" data-tour="apply-draft">
              <div className="flex items-center gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <Wand2 className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">Draft answers</p>
                  <p className="text-xs text-muted-foreground">
                    Uses your profile, selected CV text, and this job&apos;s details. You review before anything is written.
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => void draftAnswers()} disabled={busy || planning}>
                  {planning ? <Loader2 className="animate-spin" /> : null}
                  Draft
                </Button>
              </div>
              {planned && Object.keys(planned).length > 0 ? (
                <div className="mt-3 space-y-2 border-t border-border pt-3">
                  <p className="text-xs text-muted-foreground">
                    {Object.keys(planned).length} drafted
                    {confirmNeeded.size ? ` · ${confirmNeeded.size} need a look` : ""}
                  </p>
                  <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
                    {Object.entries(planned).map(([k, v]) => {
                      const f = fields.find((x) => x.index === Number(k));
                      return (
                        <li key={k} className="flex gap-2">
                          <button
                            type="button"
                            className="min-w-0 flex-1 truncate text-left hover:underline"
                            onClick={() => goTo(Number(k))}
                          >
                            <span className="font-medium">{f?.label || k}</span>
                            {v.needs_confirmation ? (
                              <span className="ml-1 text-amber-700 dark:text-amber-400">needs confirm</span>
                            ) : null}
                            <span className="mt-0.5 block truncate text-muted-foreground">{v.value}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <div className="flex gap-2">
                    <Button size="sm" onClick={applyDrafts} disabled={busy || planning}>
                      Apply drafts
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setPlanned(null);
                        setConfirmNeeded(new Set());
                      }}
                    >
                      Discard
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            {canUpload ? (
              <div className="rounded-2xl border border-border bg-card p-3.5" data-tour="apply-cv">
                <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <FileText className="size-4 text-muted-foreground" /> CV to attach
                </div>
                {cvsLoading ? (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" /> Loading CVs…
                  </p>
                ) : cvs && cvs.length > 0 ? (
                  <select
                    aria-label="CV to attach"
                    className={selectClass}
                    value={cv?.id ?? ""}
                    onChange={(e) => onCvChange(e.target.value)}
                  >
                    {cvs.some((c) => c.favourite) && cvs.some((c) => !c.favourite) ? (
                      <>
                        <optgroup label="Favourites">
                          {cvs.filter((c) => c.favourite).map((c) => cvOption(c))}
                        </optgroup>
                        <optgroup label="Other CVs">
                          {cvs.filter((c) => !c.favourite).map((c) => cvOption(c))}
                        </optgroup>
                      </>
                    ) : (
                      cvs.map((c) => cvOption(c))
                    )}
                  </select>
                ) : (
                  <CvDropzone
                    compact
                    label="Add a CV to attach"
                    onUploaded={(c, all) => {
                      onCvsChange(all);
                      onCvChange(c.id);
                    }}
                  />
                )}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground" data-tour="apply-cv">
                Attach your CV in the browser window for this session.
              </p>
            )}

            {fillIssues.length > 0 ? (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-sm" role="status">
                <p className="flex items-center gap-1.5 font-medium">
                  <TriangleAlert className="size-4" /> Check these fields
                </p>
                <ul className="mt-1 list-inside list-disc text-xs text-muted-foreground">
                  {fillIssues.slice(0, 8).map((issue, i) => (
                    <li key={`${issue.code}-${issue.field}-${i}`}>{issue.message}</li>
                  ))}
                </ul>
              </div>
            ) : null}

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
                  draftHighlight={confirmNeeded.has(currentField.index)}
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
