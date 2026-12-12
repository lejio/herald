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
}: {
  canUpload: boolean;
  busy: boolean;
  disabled: boolean;
  onFill: () => void;
  cvs: CvInfo[] | null;
  cvId: string | undefined;
  onCvChange: (id: string) => void;
  onCvsChange: (cvs: CvInfo[]) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" data-tour="apply-autofill">
      <Button size="sm" onClick={onFill} disabled={disabled || busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
        Fill
      </Button>
      {canUpload ? (
        <ChooseCv
          cvs={cvs}
          cvId={cvId}
          onCvChange={onCvChange}
          onCvsChange={onCvsChange}
          disabled={busy}
        />
      ) : (
        <p className="text-xs text-muted-foreground" data-tour="apply-cv">
          Choose CV in the browser
        </p>
      )}
    </div>
  );
}
