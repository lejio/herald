import { useState } from "react";
import { Loader2, TriangleAlert, Wand2 } from "lucide-react";
import { api, type CvInfo, type MasterCv, type MasterImport } from "@/api";
import { selectClass } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";

/**
 * Fill the master from a CV you already uploaded. The AI only transcribes; the
 * result is a proposal you look at before it replaces anything.
 */
export function ImportFromCv({
  cvs,
  hasContent,
  onImport,
}: {
  cvs: CvInfo[];
  hasContent: boolean;
  onImport: (master: MasterCv) => void;
}) {
  const [open, setOpen] = useState(false);
  const [cvId, setCvId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MasterImport | null>(null);

  const chosen = cvs.find((c) => c.id === cvId) ?? cvs.find((c) => c.isDefault) ?? cvs[0];
  const readable = cvs.filter((c) => !/\.doc$/i.test(c.fileName));

  function show(next: boolean) {
    setOpen(next);
    if (next) {
      setResult(null);
      setError(null);
      setCvId("");
    }
  }

  async function read() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      setResult(await api.importCvMaster(chosen.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const counts = result
    ? `${result.master.experience.length} roles, ${result.master.projects.length} projects, ${result.master.education.length} schools, ${result.master.skills.length} skill groups`
    : "";

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => show(true)} disabled={cvs.length === 0} title={cvs.length === 0 ? "Upload a CV in Favourites first" : undefined}>
        <Wand2 /> Import from a CV
      </Button>
      <Dialog open={open} onOpenChange={show}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Import from a CV</DialogTitle>
            <DialogDescription>
              The text of the CV you pick is sent to your AI provider (Settings, AI) and turned into
              editable fields. It copies your wording and does not improve it. Nothing changes until
              you confirm.
            </DialogDescription>
          </DialogHeader>

          {!result ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="import-cv">CV to read</Label>
                <select id="import-cv" className={selectClass} value={chosen?.id ?? ""} onChange={(e) => setCvId(e.target.value)}>
                  {readable.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.fileName})
                    </option>
                  ))}
                </select>
              </div>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3 text-sm">
              <p>
                Found {counts}.
              </p>
              {result.warnings.length ? (
                <div className="rounded-xl border border-border bg-muted/50 p-3">
                  <p className="mb-1.5 flex items-center gap-1.5 font-medium">
                    <TriangleAlert className="size-4 text-amber-500" />
                    {result.warnings.length} bullet{result.warnings.length === 1 ? " has" : "s have"} numbers that aren't in your CV
                  </p>
                  <ul className="max-h-32 space-y-1 overflow-auto text-xs text-muted-foreground">
                    {result.warnings.map((w) => (
                      <li key={w.id}>
                        <strong className="text-foreground">{w.where}:</strong> {w.text} ({w.numbers.join(", ")})
                      </li>
                    ))}
                  </ul>
                  <p className="mt-1.5 text-xs text-muted-foreground">Check these after importing.</p>
                </div>
              ) : null}
              {hasContent ? (
                <p className="text-muted-foreground">This replaces what's in your master CV now.</p>
              ) : null}
            </div>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => show(false)}>
              Cancel
            </Button>
            {!result ? (
              <Button onClick={() => void read()} disabled={busy || !chosen}>
                {busy ? <Loader2 className="animate-spin" /> : null}
                {busy ? "Reading…" : "Read this CV"}
              </Button>
            ) : (
              <Button
                onClick={() => {
                  onImport(result.master);
                  show(false);
                }}
              >
                {hasContent ? "Replace master CV" : "Use this"}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
