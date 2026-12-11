import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUp, BrainCircuit, Loader2, Sparkles, Square, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProposalCard } from "@/components/assistant/ProposalCard";
import { useAssistant } from "@/components/assistant/AssistantProvider";
import { buildTimeline } from "@/lib/assistant-view";
import { cn } from "@/lib/utils";

const GENERAL_SUGGESTIONS = [
  "Take me to my profile",
  "What's on my CV?",
  "Show my applied jobs",
  "What have you learned about me?",
];
const APPLY_SUGGESTIONS = [
  "Fill what you can from my profile",
  "Help me answer the open questions",
  "Which required fields are missing?",
];

export function AssistantPanel({
  onOpenAiSettings,
  onOpenMemory,
}: {
  onOpenAiSettings: () => void;
  onOpenMemory: () => void;
}) {
  const a = useAssistant();
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const timeline = useMemo(() => buildTimeline(a.messages), [a.messages]);

  useEffect(() => {
    if (a.open) window.setTimeout(() => inputRef.current?.focus(), 50);
  }, [a.open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [timeline.length, a.streaming, a.proposals.length, a.busy, a.error]);

  function submit() {
    const text = draft.trim();
    if (!text || a.busy) return;
    setDraft("");
    void a.send(text);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  const needsSetup = a.error != null && /Settings → AI/.test(a.error);
  const suggestions = a.inApply ? APPLY_SUGGESTIONS : GENERAL_SUGGESTIONS;
  const empty = timeline.length === 0 && !a.streaming && a.proposals.length === 0;

  return (
    <AnimatePresence>
      {a.open ? (
        <motion.section
          role="complementary"
          aria-label="AI assistant"
          data-testid="assistant-panel"
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.16, ease: "easeOut" }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              a.setOpen(false);
            }
          }}
          className={cn(
            "glass fixed z-50 flex flex-col overflow-hidden rounded-3xl border border-border shadow-[0_24px_70px_-20px_oklch(0_0_0/0.55)]",
            // Beside the page in Apply mode: stay inside the assist rail.
            a.inApply
              ? "right-4 bottom-20 h-[min(560px,62vh)] w-[min(320px,calc(100vw-2rem))]"
              : "right-5 bottom-24 h-[min(620px,76vh)] w-[min(400px,calc(100vw-2.5rem))]",
          )}
        >
          <header className="flex items-center gap-2 border-b border-border px-4 py-3">
            <Sparkles className="size-4 text-primary" aria-hidden />
            <h2 className="flex-1 text-sm font-semibold">Assistant</h2>
            <Button variant="ghost" size="icon-sm" onClick={onOpenMemory} aria-label="View memory" title="View memory">
              <BrainCircuit />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => void a.clear()}
              disabled={a.messages.length === 0}
              aria-label="Clear chat"
              title="Clear chat"
            >
              <Trash2 />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => a.setOpen(false)} aria-label="Close assistant">
              <X />
            </Button>
          </header>

          <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 py-3" aria-live="polite">
            {empty ? (
              <div className="my-auto space-y-3 text-center">
                <p className="text-sm text-muted-foreground">
                  Ask me anything, or tell me where to go. I can read your profile and CVs
                  {a.inApply ? " and help fill this application" : ""}.
                </p>
                <div className="flex flex-wrap justify-center gap-1.5">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => void a.send(s)}
                      className="rounded-full border border-border bg-background/60 px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {timeline.map((item) =>
              item.type === "activity" ? (
                <p
                  key={item.key}
                  className={cn(
                    "px-1 text-xs",
                    item.tone === "ok" && "text-foreground/80",
                    item.tone === "muted" && "text-muted-foreground",
                    item.tone === "error" && "text-destructive",
                  )}
                >
                  <span aria-hidden>{item.tone === "ok" ? "✓ " : item.tone === "error" ? "! " : "· "}</span>
                  <span>{item.text}</span>
                </p>
              ) : (
                <div
                  key={item.key}
                  className={cn(
                    "max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm",
                    item.type === "user"
                      ? "self-end bg-primary text-primary-foreground"
                      : "self-start bg-muted",
                  )}
                >
                  {item.text}
                </div>
              ),
            )}

            {a.streaming ? (
              <div className="max-w-[88%] self-start whitespace-pre-wrap break-words rounded-2xl bg-muted px-3 py-2 text-sm">
                {a.streaming}
              </div>
            ) : null}

            {a.proposals.map((call) => (
              <ProposalCard key={call.id} call={call} onApprove={a.approve} onDecline={a.decline} />
            ))}

            {a.busy && !a.streaming ? (
              <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground" role="status">
                <Loader2 className="size-3.5 animate-spin" aria-hidden />
                {a.activity ?? "Thinking…"}
              </p>
            ) : null}

            {a.error ? (
              <div className="rounded-2xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
                <p>{a.error}</p>
                {needsSetup ? (
                  <Button size="sm" variant="outline" className="mt-2" onClick={onOpenAiSettings}>
                    Open AI settings
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          <form
            className="flex items-end gap-2 border-t border-border p-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              aria-label="Message the assistant"
              placeholder={a.inApply ? "Ask about this application…" : "Ask or tell me where to go…"}
              className="max-h-28 min-h-9 flex-1 resize-none rounded-xl border border-input bg-transparent px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            />
            {a.busy ? (
              <Button type="button" size="icon" variant="outline" onClick={a.stop} aria-label="Stop">
                <Square />
              </Button>
            ) : (
              <Button type="submit" size="icon" disabled={!draft.trim()} aria-label="Send">
                <ArrowUp />
              </Button>
            )}
          </form>
        </motion.section>
      ) : null}
    </AnimatePresence>
  );
}
