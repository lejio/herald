import { Check, Loader2, TriangleAlert } from "lucide-react";

/** Inline autosave indicator. */
export function SaveBadge({ status, error }: { status: string; error: string | null }) {
  if (status === "idle") return <span className="text-xs text-muted-foreground">All changes save automatically</span>;
  if (status === "error")
    return (
      <span className="inline-flex items-center gap-1 text-xs text-destructive" role="alert">
        <TriangleAlert className="size-3.5" /> {error || "Couldn't save"}
      </span>
    );
  if (status === "saved")
    return (
      <span className="inline-flex items-center gap-1 text-xs text-status-accepted">
        <Check className="size-3.5" /> Saved
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" /> Saving…
    </span>
  );
}
