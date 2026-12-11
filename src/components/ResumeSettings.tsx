import { useEffect, useRef, useState } from "react";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";
import { api, type ResumeInfo } from "@/api";
import { Button } from "@/components/ui/button";

const MAX_BYTES = 10 * 1024 * 1024;

/** Base64-encode bytes without blowing the call stack on large files. */
export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function formatSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Pick the resume that the apply panel attaches to application forms. */
export function ResumeSettings() {
  const [resume, setResume] = useState<ResumeInfo | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .resumeInfo()
      .then((r) => setResume(r.resume))
      .catch((e) => {
        setResume(null);
        setError(e instanceof Error ? e.message : String(e));
      });
  }, []);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (file.size > MAX_BYTES) {
      setError("Resume is too large (10 MB max).");
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const res = await api.uploadResume(file.name, bytesToBase64(bytes));
      setResume(res.resume);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await api.deleteResume();
      setResume(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.doc,.docx,.rtf,.txt"
        className="sr-only"
        aria-label="Resume file"
        onChange={(e) => void onPick(e.target.files?.[0])}
      />
      {resume ? (
        <p className="flex items-center gap-2 text-sm">
          <FileText className="size-4 text-muted-foreground" aria-hidden />
          <span className="font-medium">{resume.name}</span>
          <span className="text-xs text-muted-foreground">{formatSize(resume.size)}</span>
        </p>
      ) : resume === null ? (
        <p className="text-sm text-muted-foreground">No resume saved yet.</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="gap-1.5"
        >
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}
          {resume ? "Replace resume" : "Choose resume"}
        </Button>
        {resume ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void remove()}
            className="gap-1.5"
          >
            <Trash2 />
            Remove
          </Button>
        ) : null}
      </div>
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
