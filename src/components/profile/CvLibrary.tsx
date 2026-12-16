import { useCallback, useEffect, useRef, useState } from "react";
import {
  Eye,
  FilePlus2,
  FileText,
  FolderOpen,
  Hammer,
  Heart,
  Loader2,
  Pencil,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  UploadCloud,
  Wrench,
} from "lucide-react";
import { api, type CvInfo } from "@/api";
import { EmptyState } from "@/components/form-kit";
import { TagInput } from "@/components/TagInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CV_ACCEPT,
  CV_EXT_RE,
  MAX_CV_BYTES,
  base64ToBlob,
  bytesToBase64,
  formatSize,
} from "@/lib/files";
import { cn } from "@/lib/utils";
import { revealPath } from "@/lib/native";

export function useCvs() {
  const [cvs, setCvs] = useState<CvInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await api.cvs();
      setCvs(res.cvs);
      setError(null);
    } catch (e) {
      setCvs((prev) => prev ?? []);
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { cvs, setCvs, error, setError, reload };
}

export async function fileToUpload(file: File) {
  if (!CV_EXT_RE.test(file.name)) {
    throw new Error("Use a PDF, Word, RTF or text file.");
  }
  if (file.size > MAX_CV_BYTES) throw new Error("That file is over 10 MB.");
  return { name: file.name, base64: bytesToBase64(new Uint8Array(await file.arrayBuffer())) };
}

/** Drag-and-drop (or click) upload target. */
export function CvDropzone({
  onUploaded,
  compact,
  label,
}: {
  onUploaded: (cv: CvInfo, all: CvInfo[]) => void;
  compact?: boolean;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handle(files: FileList | File[] | null | undefined) {
    const list = Array.from(files ?? []);
    if (!list.length) return;
    setBusy(true);
    setError(null);
    try {
      for (const file of list) {
        const upload = await fileToUpload(file);
        const res = await api.addCv(upload);
        onUploaded(res.cv, res.cvs);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={CV_ACCEPT}
        className="sr-only"
        aria-label="CV file"
        onChange={(e) => void handle(e.target.files)}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void handle(e.dataTransfer.files);
        }}
        className={cn(
          "flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed text-center transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
          compact ? "px-4 py-5" : "px-6 py-9",
          over
            ? "border-primary bg-accent/60"
            : "border-border bg-card/40 hover:border-primary/50 hover:bg-accent/30",
        )}
      >
        {busy ? (
          <Loader2 className="size-6 animate-spin text-primary" />
        ) : (
          <UploadCloud className="size-6 text-primary" />
        )}
        <span className="text-sm font-medium">
          {busy ? "Uploading…" : (label ?? "Drop a CV here, or click to browse")}
        </span>
        <span className="text-xs text-muted-foreground">
          PDF, Word, RTF or text · up to 10 MB
        </span>
      </button>
      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

type StudioOrigin = { type?: string; masterRev?: string; contactRev?: string };
const studioOrigin = (cv: CvInfo) => (cv.origin?.type === "studio" ? (cv.origin as StudioOrigin) : null);
export const isCvOutdated = (cv: CvInfo, masterRev: string | null, contactRev: string | null) => {
  const origin = cv.origin as (StudioOrigin & { recipe?: unknown }) | null | undefined;
  if (cv.kind !== "generated" || !origin?.recipe || (origin.type !== "studio" && origin.type !== "tailored")) return false;
  return Boolean((masterRev && origin.masterRev !== masterRev) || (contactRev && origin.contactRev !== contactRev));
};

/** Favourites (offered first when applying) and every other CV. */
export function CvLibrary({
  cvs,
  setCvs,
  error,
  setError,
  masterRev,
  contactRev,
  onEditInStudio,
  onOpenStudio,
}: {
  cvs: CvInfo[] | null;
  setCvs: (cvs: CvInfo[]) => void;
  error: string | null;
  setError: (e: string | null) => void;
  /** Revision of the current master CV, to spot generated CVs that fell behind. */
  masterRev: string | null;
  contactRev?: string | null;
  onEditInStudio: (cv: CvInfo) => void;
  onOpenStudio: () => void;
}) {
  const [editing, setEditing] = useState<CvInfo | null>(null);
  const [deleting, setDeleting] = useState<CvInfo | null>(null);
  const [preview, setPreview] = useState<{ cv: CvInfo; url: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.url);
    },
    [preview],
  );

  async function run(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyId(null);
    }
  }

  const makeDefault = (cv: CvInfo) =>
    run(cv.id, async () => setCvs((await api.updateCv(cv.id, { isDefault: true })).cvs));
  const toggleFavourite = (cv: CvInfo) =>
    run(cv.id, async () => setCvs((await api.updateCv(cv.id, { favourite: !cv.favourite })).cvs));
  const rebuild = (cv: CvInfo) => run(cv.id, async () => setCvs((await api.rebuildCv(cv.id)).cvs));

  async function showPreview(cv: CvInfo) {
    await run(cv.id, async () => {
      const file = await api.cvFile(cv.id);
      if (!file) throw new Error("That CV's file is missing.");
      const url = URL.createObjectURL(base64ToBlob(file.base64, file.mime));
      setPreview({ cv, url });
    });
  }

  const showFile = (cv: CvInfo) => run(cv.id, async () => {
    if (!cv.path || !(await revealPath(cv.path))) throw new Error("Couldn't reveal this CV in Finder.");
  });

  useEffect(() => {
    if (preview && cvs?.some((cv) => cv.id === preview.cv.id && cv.updatedAt !== preview.cv.updatedAt)) {
      setPreview(null);
    }
  }, [cvs, preview]);

  async function onReplace(file: File | undefined) {
    const id = replaceTarget.current;
    if (!file || !id) return;
    await run(id, async () => {
      const upload = await fileToUpload(file);
      setCvs((await api.updateCv(id, upload)).cvs);
    });
    if (replaceRef.current) replaceRef.current.value = "";
  }

  if (cvs === null) {
    return <p className="text-sm text-muted-foreground">Loading CVs…</p>;
  }

  const favourites = cvs.filter((c) => c.favourite);
  const others = cvs.filter((c) => !c.favourite);

  const card = (cv: CvInfo) => {
    const studio = studioOrigin(cv);
    const stale = isCvOutdated(cv, masterRev, contactRev ?? null);
    return (
      <li
        key={cv.id}
        className={cn(
          "group relative flex flex-col gap-3 rounded-2xl border bg-card p-4 transition-shadow hover:shadow-md",
          cv.isDefault ? "border-primary/60 ring-1 ring-primary/30" : "border-border",
        )}
      >
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
            {studio || cv.kind === "generated" ? <Sparkles className="size-5" /> : <FileText className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{cv.label}</p>
            <p className="truncate text-xs text-muted-foreground">
              {cv.fileName} · {formatSize(cv.size)}
            </p>
            <p className="text-[11px] text-muted-foreground">Updated {fmtDate(cv.updatedAt)}</p>
          </div>
          <button
            type="button"
            onClick={() => void toggleFavourite(cv)}
            disabled={cv.isDefault || busyId === cv.id}
            aria-pressed={cv.favourite}
            aria-label={
              cv.isDefault
                ? `${cv.label} is the default, so it's always a favourite`
                : cv.favourite
                  ? `Remove ${cv.label} from favourites`
                  : `Add ${cv.label} to favourites`
            }
            title={cv.isDefault ? "The default is always a favourite" : cv.favourite ? "Remove from favourites" : "Add to favourites"}
            className={cn(
              "rounded-full p-1.5 transition-colors disabled:opacity-50",
              cv.favourite ? "text-rose-500" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Heart className={cn("size-[18px]", cv.favourite && "fill-current")} />
          </button>
          <button
            type="button"
            onClick={() => (cv.isDefault ? undefined : void makeDefault(cv))}
            aria-label={cv.isDefault ? "Default CV" : `Make ${cv.label} the default`}
            title={cv.isDefault ? "Default CV" : "Make default"}
            className={cn(
              "rounded-full p-1.5 transition-colors",
              cv.isDefault ? "text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Star className={cn("size-[18px]", cv.isDefault && "fill-current")} />
          </button>
        </div>
        {cv.tags.length || studio || cv.kind === "generated" || cv.isDefault ? (
          <div className="flex flex-wrap gap-1">
            {cv.isDefault ? <Badge>Default</Badge> : null}
            {studio || cv.kind === "generated" ? <Badge variant="outline">Generated</Badge> : null}
            {stale ? <Badge variant="outline" className="border-amber-500/60 text-amber-600 dark:text-amber-400">Out of date</Badge> : null}
            {cv.tags.map((t) => (
              <Badge key={t} variant="secondary">
                {t}
              </Badge>
            ))}
          </div>
        ) : null}
        {stale ? (
          <p className="text-xs text-muted-foreground">This PDF is waiting to be refreshed from your latest details.</p>
        ) : null}
        <div className="mt-auto flex flex-wrap items-center gap-1">
          {stale ? (
            <Button size="sm" variant="secondary" onClick={() => void rebuild(cv)} disabled={busyId === cv.id}>
              {busyId === cv.id ? <Loader2 className="animate-spin" /> : <Hammer />}
              Rebuild
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => void showPreview(cv)} disabled={busyId === cv.id}>
            {busyId === cv.id && !stale ? <Loader2 className="animate-spin" /> : <Eye />}
            Preview
          </Button>
          {cv.path ? (
            <Button size="sm" variant="ghost" onClick={() => void showFile(cv)} disabled={busyId === cv.id} title={cv.path}>
              <FolderOpen /> Show file
            </Button>
          ) : null}
          {studio ? (
            <Button size="sm" variant="ghost" onClick={() => onEditInStudio(cv)}>
              <Wrench />
              Edit in studio
            </Button>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                replaceTarget.current = cv.id;
                replaceRef.current?.click();
              }}
            >
              <RefreshCw />
              Replace
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setEditing(cv)}>
            <Pencil />
            Rename
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            className="ml-auto text-muted-foreground hover:text-destructive"
            aria-label={`Delete ${cv.label}`}
            onClick={() => setDeleting(cv)}
          >
            <Trash2 />
          </Button>
        </div>
      </li>
    );
  };

  return (
    <div className="space-y-6">
      <input
        ref={replaceRef}
        type="file"
        accept={CV_ACCEPT}
        className="sr-only"
        aria-label="Replacement CV file"
        onChange={(e) => void onReplace(e.target.files?.[0])}
      />

      {cvs.length === 0 ? (
        <EmptyState
          icon={<FilePlus2 className="size-6" />}
          title="No CVs yet"
          description="Upload the CVs you already use, or build one from your master CV in the studio. Favourites are offered first in Apply mode."
          action={<Button onClick={onOpenStudio}>Open the studio</Button>}
        />
      ) : (
        <>
          <section className="space-y-3" aria-label="Favourites">
            <div>
              <h3 className="text-sm font-semibold">Favourites</h3>
              <p className="text-xs text-muted-foreground">Offered first when you apply. The default is used unless you pick another.</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2">{favourites.map(card)}</ul>
          </section>
          {others.length ? (
            <section className="space-y-3" aria-label="Other CVs">
              <div>
                <h3 className="text-sm font-semibold">Other CVs</h3>
                <p className="text-xs text-muted-foreground">Still available when applying, listed after your favourites.</p>
              </div>
              <ul className="grid gap-3 sm:grid-cols-2">{others.map(card)}</ul>
            </section>
          ) : null}
        </>
      )}

      <CvDropzone
        compact={cvs.length > 0}
        label={cvs.length ? "Upload another CV" : undefined}
        onUploaded={(_cv, all) => setCvs(all)}
      />

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <EditCvDialog
        cv={editing}
        onClose={() => setEditing(null)}
        onSaved={(all) => {
          setCvs(all);
          setEditing(null);
        }}
      />

      <Dialog open={deleting != null} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete this CV?</DialogTitle>
            <DialogDescription>
              {deleting?.label} will be removed from this device. Applications you've already
              sent aren't affected.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const target = deleting;
                setDeleting(null);
                if (target) void run(target.id, async () => setCvs((await api.deleteCv(target.id)).cvs));
              }}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={preview != null}
        onOpenChange={(o) => {
          if (!o) setPreview(null);
        }}
      >
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{preview?.cv.label}</DialogTitle>
            <DialogDescription>Saved PDF used for applications.</DialogDescription>
          </DialogHeader>
          {preview?.cv.mime === "application/pdf" ? (
            <div className="max-h-[min(75vh,60rem)] overflow-auto rounded-lg border border-border bg-muted/40">
              <div className="relative w-full bg-white" style={{ aspectRatio: "8.5 / 11" }}>
                <iframe
                  title={preview.cv.label}
                  src={`${preview.url}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
                  className="absolute inset-0 h-full w-full border-0"
                />
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Preview is available for PDFs. This file will still be attached to applications.
            </p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EditCvDialog({
  cv,
  onClose,
  onSaved,
}: {
  cv: CvInfo | null;
  onClose: () => void;
  onSaved: (all: CvInfo[]) => void;
}) {
  const [label, setLabel] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cv) {
      setLabel(cv.label);
      setTags(cv.tags);
      setError(null);
    }
  }, [cv]);

  async function save() {
    if (!cv) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.updateCv(cv.id, { label, tags });
      onSaved(res.cvs);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={cv != null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Edit CV</DialogTitle>
          <DialogDescription>
            Name it for the kind of role it targets, for example "Backend" or "Data science".
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="cv-label">Name</Label>
            <Input id="cv-label" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cv-tags">Tags</Label>
            <TagInput id="cv-tags" values={tags} onChange={setTags} placeholder="ml, backend, internship" />
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={busy || !label.trim()}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
