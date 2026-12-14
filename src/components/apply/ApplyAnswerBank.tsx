import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookmarkPlus, Loader2, Plus, Trash2, X } from "lucide-react";
import {
  api,
  type ApplyField,
  type ProfileAnswer,
  type UserProfile,
} from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { emitDataChanged } from "@/lib/data-events";
import { ANSWER_STARTERS } from "@/lib/profile-options";
import {
  suggestPinAnswers,
  upsertAnswer,
} from "@/lib/suggest-pin-answers";

type Props = {
  profile: UserProfile | null;
  fields: ApplyField[];
  onProfileChange: (profile: UserProfile) => void;
};

function nextId() {
  return `a${Date.now().toString(36)}`;
}

export function ApplyAnswerBank({ profile, fields, onProfileChange }: Props) {
  const answers = profile?.answers ?? [];
  const [local, setLocal] = useState<ProfileAnswer[]>(answers);
  const [dismissed, setDismissed] = useState<Set<number>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const saveTimer = useRef<number | null>(null);
  const pendingSave = useRef(false);
  const answersKey = answers.map((a) => `${a.id}:${a.question}:${a.answer}`).join("|");
  const fieldsKey = fields.map((f) => f.index).join(",");

  // Sync when profile reloads from elsewhere (skip while our save is in flight).
  useEffect(() => {
    if (pendingSave.current) return;
    setLocal(answers);
    // answersKey tracks content; answers is the source of truth for setLocal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answersKey]);

  // Reset dismissals when the form field set changes meaningfully.
  useEffect(() => {
    setDismissed(new Set());
  }, [fieldsKey]);

  const persist = useCallback(
    async (next: ProfileAnswer[]) => {
      pendingSave.current = true;
      setBusy(true);
      setError(null);
      try {
        const state = await api.updateProfile({ answers: next });
        onProfileChange(state.profile);
        emitDataChanged("profile");
        setLocal(state.profile.answers);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        pendingSave.current = false;
        setBusy(false);
      }
    },
    [onProfileChange],
  );

  const schedulePersist = useCallback(
    (next: ProfileAnswer[]) => {
      setLocal(next);
      pendingSave.current = true;
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void persist(next);
      }, 450);
    },
    [persist],
  );

  useEffect(() => {
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, []);

  const suggestions = useMemo(
    () => suggestPinAnswers(fields, local, { dismissed }),
    [fields, local, dismissed],
  );

  const unusedStarters = ANSWER_STARTERS.filter(
    (q) => !local.some((a) => a.question === q),
  ).slice(0, 3);

  function patchAt(i: number, patch: Partial<ProfileAnswer>) {
    const next = local.map((a, idx) => (idx === i ? { ...a, ...patch } : a));
    schedulePersist(next);
  }

  function removeAt(i: number) {
    const next = local.filter((_, idx) => idx !== i);
    void persist(next);
  }

  function addBlank(question = "") {
    const next = [...local, { id: nextId(), question, answer: "" }];
    void persist(next);
  }

  async function pinSuggestion(s: { question: string; answer: string; fieldIndex: number }) {
    const next = upsertAnswer(local, { question: s.question, answer: s.answer });
    setDismissed((prev) => new Set(prev).add(s.fieldIndex));
    await persist(next);
  }

  if (!profile) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Loading profile…
      </p>
    );
  }

  return (
    <div className="space-y-4" data-testid="apply-answer-bank">
      <p className="text-xs text-muted-foreground">
        Saved answers help Fill on future applications. Keep only the ones that keep coming up.
      </p>

      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {suggestions.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-foreground">Save from this form</p>
          <ul className="space-y-2">
            {suggestions.map((s) => (
              <li
                key={s.fieldIndex}
                className="rounded-lg border border-border bg-muted/25 p-2.5"
              >
                <p className="text-xs font-medium leading-snug">{s.question}</p>
                <p className="mt-1 line-clamp-2 text-[11px] text-muted-foreground">
                  {s.answer}
                </p>
                <div className="mt-2 flex gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void pinSuggestion(s)}
                  >
                    {busy ? <Loader2 className="animate-spin" /> : <BookmarkPlus />}
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="text-muted-foreground"
                    onClick={() =>
                      setDismissed((prev) => new Set(prev).add(s.fieldIndex))
                    }
                    aria-label="Dismiss suggestion"
                  >
                    <X />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-2">
        {local.length === 0 && suggestions.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No saved answers yet. Add a custom one, or fill the form and pin suggestions here.
          </p>
        ) : null}

        {local.map((a, i) => (
          <div
            key={a.id}
            className="space-y-2 rounded-lg border border-border bg-muted/20 p-2.5"
          >
            <Input
              value={a.question}
              onChange={(e) => patchAt(i, { question: e.target.value })}
              placeholder="Question"
              aria-label="Question"
              className="h-8 text-xs"
            />
            <Textarea
              value={a.answer}
              onChange={(e) => patchAt(i, { answer: e.target.value })}
              placeholder="Your answer"
              aria-label="Answer"
              rows={3}
              className="min-h-[4.5rem] text-xs"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-destructive"
              onClick={() => removeAt(i)}
            >
              <Trash2 /> Remove
            </Button>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => addBlank()}
        >
          <Plus /> Add answer
        </Button>
        {unusedStarters.map((q) => (
          <Button
            key={q}
            type="button"
            variant="ghost"
            size="sm"
            className="max-w-full truncate text-muted-foreground"
            disabled={busy}
            onClick={() => addBlank(q)}
            title={q}
          >
            <Plus /> {q.length > 28 ? `${q.slice(0, 26)}…` : q}
          </Button>
        ))}
        {busy ? (
          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Loader2 className="size-3 animate-spin" aria-hidden />
            Saving…
          </span>
        ) : null}
      </div>
    </div>
  );
}
