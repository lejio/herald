import { useState } from "react";
import { BookmarkPlus, Check, Loader2, SlidersHorizontal, UserRoundPen, X } from "lucide-react";
import type { MemoryKind, PendingToolCall } from "@/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { selectClass } from "@/components/form-kit";
import { describePrefsPatch, flattenPatch } from "@/lib/assistant-view";

const KINDS: { id: MemoryKind; label: string }[] = [
  { id: "fact", label: "Fact" },
  { id: "link", label: "Link" },
  { id: "preference", label: "Preference" },
  { id: "answer", label: "Answer" },
  { id: "note", label: "Note" },
];

/**
 * A suggestion from the assistant. Nothing is saved until the user presses
 * Save; memory suggestions can be edited first.
 */
export function ProposalCard({
  call,
  onApprove,
  onDecline,
}: {
  call: PendingToolCall;
  onApprove: (call: PendingToolCall, edited?: Record<string, unknown>) => Promise<void>;
  onDecline: (call: PendingToolCall) => void;
}) {
  const isMemory = call.name === "propose_memory";
  const args = call.arguments as Record<string, any>;
  const [kind, setKind] = useState<MemoryKind>((args.kind as MemoryKind) || "fact");
  const [key, setKey] = useState(String(args.key ?? ""));
  const [value, setValue] = useState(String(args.value ?? ""));
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await onApprove(call, isMemory ? { kind, key, value } : undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  const isPrefs = call.name === "propose_preferences_update";
  const Icon = isMemory ? BookmarkPlus : isPrefs ? SlidersHorizontal : UserRoundPen;
  const lines = isMemory ? [] : isPrefs ? describePrefsPatch(args.patch) : flattenPatch(args.patch);

  return (
    <div
      className="rounded-2xl border border-primary/30 bg-primary/5 p-3 text-sm"
      role="group"
      aria-label={isMemory ? "Suggested memory" : isPrefs ? "Suggested preferences change" : "Suggested profile change"}
      data-testid="proposal-card"
    >
      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-primary">
        <Icon className="size-3.5" aria-hidden />
        {isMemory ? "Remember this?" : isPrefs ? "Update your preferences?" : "Update your profile?"}
      </div>

      {isMemory ? (
        editing ? (
          <div className="grid gap-2">
            <select
              aria-label="Memory type"
              value={kind}
              onChange={(e) => setKind(e.target.value as MemoryKind)}
              className={selectClass}
            >
              {KINDS.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.label}
                </option>
              ))}
            </select>
            <Input aria-label="Memory title" value={key} onChange={(e) => setKey(e.target.value)} />
            <Textarea
              aria-label="Memory content"
              className="min-h-16"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
        ) : (
          <div>
            <p className="font-medium">{key}</p>
            <p className="mt-0.5 break-words text-muted-foreground">{value}</p>
          </div>
        )
      ) : (
        <div>
          {args.summary ? <p className="font-medium">{String(args.summary)}</p> : null}
          {lines.length ? (
            <ul className="mt-1 space-y-0.5 font-mono text-xs text-muted-foreground">
              {lines.slice(0, 12).map((l) => (
                <li key={l} className="break-words">
                  {l}
                </li>
              ))}
              {lines.length > 12 ? <li>…and {lines.length - 12} more</li> : null}
            </ul>
          ) : null}
        </div>
      )}

      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex items-center gap-2">
        <Button size="sm" onClick={() => void save()} disabled={busy || (isMemory && (!key.trim() || !value.trim()))}>
          {busy ? <Loader2 className="animate-spin" /> : <Check />}
          Save
        </Button>
        {isMemory && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)} disabled={busy}>
            Edit
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => onDecline(call)} disabled={busy}>
          <X />
          Not now
        </Button>
      </div>
    </div>
  );
}
