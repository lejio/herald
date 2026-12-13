import { Loader2, Sparkles } from "lucide-react";
import type { CvInfo } from "@/api";
import { ChooseCv } from "@/components/apply/ChooseCv";
import { Button } from "@/components/ui/button";

export function ApplyActions({
  canUpload,
  busy,
  disabled,
  onFill,
  cvs,
  cvId,
  onCvChange,
  onCvsChange,
  tailoredCvId,
}: {
  canUpload: boolean;
  busy: boolean;
  disabled: boolean;
  onFill: () => void;
  cvs: CvInfo[] | null;
  cvId: string | undefined;
  onCvChange: (id: string) => void;
  onCvsChange: (cvs: CvInfo[]) => void;
  tailoredCvId?: string;
}) {
  return (
    <div className="space-y-1.5" data-tour="apply-autofill">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onFill} disabled={disabled || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
          Fill
        </Button>
        <ChooseCv
          cvs={cvs}
          cvId={cvId}
          onCvChange={onCvChange}
          onCvsChange={onCvsChange}
          disabled={busy}
          tailoredCvId={tailoredCvId}
        />
      </div>
      {!canUpload ? (
        <p className="text-xs text-muted-foreground">
          This page won&apos;t take an automatic attach — use Show in Finder, then upload that file in the browser.
        </p>
      ) : null}
    </div>
  );
}
