import { useEffect, type MutableRefObject } from "react";
import { Sparkles, X } from "lucide-react";
import { AssistantPanel } from "@/components/assistant/AssistantPanel";
import { useAssistant } from "@/components/assistant/AssistantProvider";
import { formatChord } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

/** Floating button + panel. Lives inside <AssistantProvider>. */
export function AssistantMount({
  toggleRef,
  onOpenAiSettings,
  onOpenMemory,
}: {
  /** Lets App-level shortcuts toggle the panel. */
  toggleRef: MutableRefObject<(() => void) | null>;
  onOpenAiSettings: () => void;
  onOpenMemory: () => void;
}) {
  const a = useAssistant();

  useEffect(() => {
    toggleRef.current = a.toggle;
    return () => {
      toggleRef.current = null;
    };
  }, [a.toggle, toggleRef]);

  const hint = formatChord({ key: "j", meta: true }).join("");

  return (
    <>
      <button
        type="button"
        data-testid="assistant-fab"
        data-tour="assistant"
        onClick={a.toggle}
        aria-label={a.open ? "Close assistant" : "Open assistant"}
        aria-expanded={a.open}
        title={`Assistant (${hint})`}
        className={cn(
          "fixed right-5 bottom-5 z-50 flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_10px_30px_-8px_var(--glow)] outline-none transition-transform hover:scale-105 focus-visible:ring-3 focus-visible:ring-ring/50 active:scale-95",
          a.inApply && "right-4 bottom-4",
        )}
      >
        {a.open ? <X className="size-5" aria-hidden /> : <Sparkles className="size-5" aria-hidden />}
      </button>
      <AssistantPanel onOpenAiSettings={onOpenAiSettings} onOpenMemory={onOpenMemory} />
    </>
  );
}
