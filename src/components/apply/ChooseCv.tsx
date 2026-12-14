import { useRef, useState } from "react";
import { FolderOpen, Loader2 } from "lucide-react";
import { api, type CvInfo } from "@/api";
import { selectClass } from "@/components/form-kit";
import { fileToUpload } from "@/components/profile/CvLibrary";
import { CV_ACCEPT } from "@/lib/files";
import { revealPath } from "@/lib/native";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const UPLOAD = "__upload__";

function cvOption(c: CvInfo, tailoredCvId?: string) {
  const forJob = tailoredCvId && c.id === tailoredCvId;
  return (
    <option key={c.id} value={c.id}>
      {c.label}
      {forJob ? " (for this job)" : c.isDefault ? " (default)" : ""}
    </option>
  );
}

export function ChooseCv({
  cvs,
  cvId,
  onCvChange,
  onCvsChange,
  disabled,
  tailoredCvId,
}: {
  cvs: CvInfo[] | null;
  cvId: string | undefined;
  onCvChange: (id: string) => void;
  onCvsChange: (cvs: CvInfo[]) => void;
  disabled?: boolean;
  tailoredCvId?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealBusy, setRevealBusy] = useState(false);

  const selected =
    cvs?.find((c) => c.id === cvId) ?? cvs?.find((c) => c.isDefault) ?? cvs?.[0];
  const isTailored = Boolean(tailoredCvId && selected?.id === tailoredCvId);

  async function uploadFiles(files: FileList | null) {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setBusy(true);
    setError(null);
    try {
      let last: CvInfo | null = null;
      let all: CvInfo[] = cvs ?? [];
      for (const file of list) {
        const res = await api.addCv(await fileToUpload(file));
        last = res.cv;
        all = res.cvs;
      }
      onCvsChange(all);
      if (last) onCvChange(last.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function showInFinder() {
    setRevealBusy(true);
    setError(null);
    try {
      let target = selected?.path;
      if (!target) {
        const usage = await api.storage();
        target = `${usage.dataRoot.replace(/\/$/, "")}/data/cvs`;
      }
      const ok = await revealPath(target);
      if (!ok) {
        setError("Couldn't open Finder for that path.");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRevealBusy(false);
    }
  }

  if (cvs === null) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground" data-tour="apply-cv">
        <Loader2 className="size-3.5 animate-spin" /> Loading CVs…
      </p>
    );
  }

  return (
    <div className="w-full min-w-0 space-y-1.5" data-tour="apply-cv">
      <label className="text-[13px] font-medium" htmlFor="apply-choose-cv">
        Resume
      </label>
      <div className="flex min-w-0 items-center gap-2">
        <input
          ref={inputRef}
          type="file"
          accept={CV_ACCEPT}
          className="sr-only"
          onChange={(e) => void uploadFiles(e.target.files)}
        />
        <select
          id="apply-choose-cv"
          aria-label="Choose CV"
          className={cn(selectClass, "h-11 flex-1 text-base md:text-base")}
          disabled={disabled || busy}
          value={selected?.id ?? ""}
          onChange={(e) => {
            if (e.target.value === UPLOAD) {
              // Reset so the same option can be chosen again next time.
              e.target.value = selected?.id ?? "";
              inputRef.current?.click();
              return;
            }
            onCvChange(e.target.value);
          }}
        >
          {cvs.length === 0 ? <option value="">No CVs yet</option> : null}
          {cvs.some((c) => c.favourite) && cvs.some((c) => !c.favourite) ? (
            <>
              <optgroup label="Favourites">
                {cvs.filter((c) => c.favourite).map((c) => cvOption(c, tailoredCvId))}
              </optgroup>
              <optgroup label="Other CVs">
                {cvs.filter((c) => !c.favourite).map((c) => cvOption(c, tailoredCvId))}
              </optgroup>
            </>
          ) : (
            cvs.map((c) => cvOption(c, tailoredCvId))
          )}
          <option value={UPLOAD}>{busy ? "Uploading…" : "Upload new…"}</option>
        </select>
        <Button
          type="button"
          size="lg"
          variant="outline"
          className="shrink-0"
          disabled={disabled || revealBusy}
          onClick={() => void showInFinder()}
          title="Show CV file in Finder"
          aria-label="Show CV file in Finder"
        >
          {revealBusy ? <Loader2 className="size-4 animate-spin" /> : <FolderOpen className="size-4" />}
        </Button>
      </div>
      {selected ? (
        <p className="truncate text-xs text-muted-foreground">
          {isTailored ? "Tailored for this job · " : null}
          {selected.fileName}
        </p>
      ) : (
        <p className="text-xs text-muted-foreground">Add a CV, then Show in Finder to attach it on the page.</p>
      )}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
