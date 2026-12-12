import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { api, type CvInfo } from "@/api";
import { selectClass } from "@/components/form-kit";
import { fileToUpload } from "@/components/profile/CvLibrary";
import { CV_ACCEPT } from "@/lib/files";

const UPLOAD = "__upload__";

function cvOption(c: CvInfo) {
  return (
    <option key={c.id} value={c.id}>
      {c.label}
      {c.isDefault ? " (default)" : ""}
    </option>
  );
}

export function ChooseCv({
  cvs,
  cvId,
  onCvChange,
  onCvsChange,
  disabled,
}: {
  cvs: CvInfo[] | null;
  cvId: string | undefined;
  onCvChange: (id: string) => void;
  onCvsChange: (cvs: CvInfo[]) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected =
    cvs?.find((c) => c.id === cvId) ?? cvs?.find((c) => c.isDefault) ?? cvs?.[0];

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

  if (cvs === null) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground" data-tour="apply-cv">
        <Loader2 className="size-3.5 animate-spin" /> Loading CVs…
      </p>
    );
  }

  return (
    <div className="min-w-0 flex-1" data-tour="apply-cv">
      <input
        ref={inputRef}
        type="file"
        accept={CV_ACCEPT}
        className="sr-only"
        onChange={(e) => void uploadFiles(e.target.files)}
      />
      <select
        aria-label="Choose CV"
        className={selectClass}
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
              {cvs.filter((c) => c.favourite).map((c) => cvOption(c))}
            </optgroup>
            <optgroup label="Other CVs">
              {cvs.filter((c) => !c.favourite).map((c) => cvOption(c))}
            </optgroup>
          </>
        ) : (
          cvs.map((c) => cvOption(c))
        )}
        <option value={UPLOAD}>{busy ? "Uploading…" : "Upload new…"}</option>
      </select>
      {error ? <p className="mt-1 text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
