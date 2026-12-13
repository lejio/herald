import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Download, Loader2 } from "lucide-react";
import { api, type CvRecipe, type FitReport, type MasterCv } from "@/api";
import { describeFit } from "@/components/cvs/CvStudio";
import { EmptyState } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import { base64ToBlob } from "@/lib/files";

/** Full master as PDF: no page cap, nothing hidden, master summary/headline. */
export function fullMasterRecipe(base: CvRecipe): CvRecipe {
  return {
    ...base,
    maxPages: 0,
    hidden: [],
    summaryMode: "master",
    headline: null,
  };
}

function isEmptyMaster(master: MasterCv) {
  return (
    !master.summary &&
    master.experience.length + master.projects.length + master.education.length + master.skills.length === 0
  );
}

/**
 * Read-only multi-page PDF of the full master CV. No recipe/edit controls —
 * Studio is where you craft shorter versions from this record.
 */
export function MasterCvPreview({
  master,
  baseRecipe,
  toolbar,
}: {
  master: MasterCv;
  baseRecipe: CvRecipe;
  toolbar?: ReactNode;
}) {
  const recipe = useMemo(() => fullMasterRecipe(baseRecipe), [baseRecipe]);
  const empty = isEmptyMaster(master);
  const [preview, setPreview] = useState<{ url: string; blob: Blob; report: FitReport } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    if (empty) {
      setPreview(null);
      setError(null);
      setLoading(false);
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    const t = window.setTimeout(async () => {
      try {
        const res = await api.previewCv(recipe, master, ctl.signal);
        const blob = base64ToBlob(res.pdfBase64, "application/pdf");
        const url = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        setPreview({ url, blob, report: res.report });
        setError(null);
        setLoading(false);
      } catch (e) {
        if (ctl.signal.aborted) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    }, 450);
    return () => {
      window.clearTimeout(t);
      ctl.abort();
    };
  }, [recipe, master, empty]);

  useEffect(
    () => () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );

  function download() {
    if (!preview) return;
    const a = document.createElement("a");
    a.href = preview.url;
    a.download = "Master-CV.pdf";
    a.click();
  }

  if (empty) {
    return (
      <div className="space-y-6">
        {toolbar}
        <EmptyState
          title="Your master CV is empty"
          description="Import a CV you already have, or open Edit to fill in roles, education, and skills. Contact details come from your Profile."
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {toolbar}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground" data-testid="master-preview-fit">
          {preview ? describeFit(preview.report) : loading ? "Building preview…" : null}
        </p>
        <Button variant="ghost" size="sm" onClick={download} disabled={!preview}>
          <Download /> Download PDF
        </Button>
      </div>

      <div className="relative max-h-[min(78vh,60rem)] overflow-auto rounded-2xl border border-border bg-muted/40">
        {preview ? (
          <div
            className="relative w-full bg-white"
            style={{
              aspectRatio:
                recipe.paper === "a4"
                  ? `210 / ${297 * Math.max(1, preview.report.pages)}`
                  : `8.5 / ${11 * Math.max(1, preview.report.pages)}`,
            }}
          >
            <iframe
              title="Master CV preview"
              src={`${preview.url}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
              className="absolute inset-0 h-full w-full border-0"
            />
          </div>
        ) : (
          <div className="flex h-96 items-center justify-center text-sm text-muted-foreground">
            {error ? null : (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" /> Building your master CV…
              </>
            )}
          </div>
        )}
        {loading && preview ? (
          <span className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-xs shadow">
            <Loader2 className="size-3 animate-spin" /> Updating
          </span>
        ) : null}
        {error ? (
          <p className="p-4 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
