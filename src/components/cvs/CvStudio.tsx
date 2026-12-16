import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Download, Loader2, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { CONTACT_LINE_LIMIT, personalChecklist } from "../../../shared/cv-personal.mjs";
import { api, type CvInfo, type CvRecipe, type FitReport, type MasterCv, type UserProfile } from "@/api";
import { EmptyState, Field, TextField } from "@/components/form-kit";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Segmented } from "@/components/ui/segmented";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { base64ToBlob } from "@/lib/files";
import { cn } from "@/lib/utils";

export type StudioSeed = { cvId: string; label: string; recipe: CvRecipe };

function withInkAccent(recipe: CvRecipe): CvRecipe {
  return recipe.accent === "ink" ? recipe : { ...recipe, accent: "ink" };
}

export function describeFit(r: FitReport) {
  const pages = `${r.pages} page${r.pages === 1 ? "" : "s"}`;
  return r.maxPages > 0 ? `${pages} · ${r.fill}% full · ${r.fontPt}pt type` : `${pages} · ${r.fontPt}pt type`;
}

function FitSummary({ report }: { report: FitReport }) {
  const [showAll, setShowAll] = useState(false);
  const limit = report.maxPages;
  const room = limit === 1 && report.fits && report.dropped.length === 0 && report.fill < 75;
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3.5 text-sm" data-testid="fit-report">
      <p className={cn("flex items-center gap-2 font-medium", !report.fits && "text-destructive")}>
        {report.fits ? <CheckCircle2 className="size-4 text-status-accepted" /> : <TriangleAlert className="size-4" />}
        {describeFit(report)}
      </p>
      {!report.fits ? (
        <p className="text-xs text-muted-foreground">
          This is {report.pages} pages even after trimming everything it is allowed to. Hide more items below, or allow more pages.
        </p>
      ) : null}
      {report.dropped.length ? (
        <div className="text-xs text-muted-foreground">
          <p>
            Trimmed {report.dropped.length} item{report.dropped.length === 1 ? "" : "s"} to fit. Your master CV is untouched.{" "}
            <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Hide" : "See what"}
            </button>
          </p>
          {showAll ? (
            <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
              {report.dropped.map((d) => (
                <li key={d.id}>{d.label}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {room ? <p className="text-xs text-muted-foreground">There's room to spare. Add more to your master CV if you have it.</p> : null}
    </div>
  );
}

export function CvStudio({
  master,
  baseRecipe,
  seed,
  ensureSaved,
  onSaved,
  onGoMaster,
  onClearSeed,
  onRefreshSource,
}: {
  master: MasterCv;
  baseRecipe: CvRecipe;
  seed: StudioSeed | null;
  ensureSaved: () => Promise<void>;
  onSaved: (cvs: CvInfo[]) => void;
  onGoMaster: () => void;
  onClearSeed: () => void;
  onRefreshSource: () => Promise<unknown>;
}) {
  const [recipe, setRecipe] = useState<CvRecipe>(() => withInkAccent(seed?.recipe ?? baseRecipe));
  const [label, setLabel] = useState(seed?.label ?? "");
  const [favourite, setFavourite] = useState(true);
  const [makeDefault, setMakeDefault] = useState(false);
  const [replaceId, setReplaceId] = useState<string | null>(seed?.cvId ?? null);
  const [preview, setPreview] = useState<{ url: string; blob: Blob; report: FitReport; sourceRev: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileNote, setProfileNote] = useState<string | null>(null);
  const [previewSerial, setPreviewSerial] = useState(0);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    api
      .profile()
      .then((state) => {
        if (live) setProfile(state.profile);
      })
      .catch(() => {
        if (live) setProfileNote("Couldn't load your profile, so these choices aren't available.");
      });
    return () => {
      live = false;
    };
  }, []);

  // A different CV was chosen for editing from the library.
  useEffect(() => {
    if (!seed) return;
    setRecipe(withInkAccent(seed.recipe));
    setLabel(seed.label);
    setReplaceId(seed.cvId);
  }, [seed]);

  const empty =
    !master.summary &&
    master.experience.length + master.projects.length + master.education.length + master.skills.length === 0;

  const set = useCallback(<K extends keyof CvRecipe>(key: K, value: CvRecipe[K]) => setRecipe((r) => ({ ...r, [key]: value })), []);
  const hidden = useMemo(() => new Set(recipe.hidden), [recipe.hidden]);
  const toggle = (id: string) =>
    set("hidden", hidden.has(id) ? recipe.hidden.filter((x) => x !== id) : [...recipe.hidden, id]);

  // Live preview: the real PDF, rebuilt shortly after the last change.
  useEffect(() => {
    if (empty) return;
    const ctl = new AbortController();
    setLoading(true);
    setPreview(null);
    const t = window.setTimeout(async () => {
      try {
        // The saved CV is built from the stored master. Preview that same
        // source so a draft or stale client copy cannot show a different PDF.
        const res = await api.previewCv(recipe, undefined, ctl.signal);
        if (ctl.signal.aborted) return;
        if (!res.sourceRev) throw new Error("Herald's bridge is out of date. Restart Herald before editing CVs.");
        const blob = base64ToBlob(res.pdfBase64, "application/pdf");
        const url = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        setPreview({ url, blob, report: res.report, sourceRev: res.sourceRev });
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
  }, [recipe, master, empty, previewSerial]);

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
    a.download = `${(label || "CV").replace(/[^\w-]+/g, "-")}.pdf`;
    a.click();
  }

  async function save(asNew: boolean) {
    setSaving(true);
    try {
      await ensureSaved();
      const res = await api.saveStudioCv({
        recipe,
        label: label.trim(),
        favourite,
        makeDefault,
        replaceId: asNew ? undefined : (replaceId ?? undefined),
        expectedSourceRev: preview?.sourceRev,
      });
      onSaved(res.cvs);
      setReplaceId(res.cv.id);
      // After saving, show the exact file now used by Favourites and Apply.
      const saved = await api.cvFile(res.cv.id).catch(() => null);
      if (saved?.mime === "application/pdf") {
        const blob = base64ToBlob(saved.base64, saved.mime);
        const url = URL.createObjectURL(blob);
        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        urlRef.current = url;
        setPreview({ url, blob, report: res.report, sourceRev: preview?.sourceRev ?? "" });
      }
      toast.success(asNew || !replaceId ? "Saved to your CVs" : "CV updated", { description: describeFit(res.report) });
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      toast.error(message);
      if (message.startsWith("The master CV or profile changed since this preview")) {
        await onRefreshSource().catch(() => {});
        api.profile().then((state) => setProfile(state.profile)).catch(() => {});
        setPreviewSerial((n) => n + 1);
      }
    } finally {
      setSaving(false);
    }
  }

  if (empty) {
    return (
      <EmptyState
        title="Your master CV is empty"
        description="The studio builds CVs from your master record. Add your roles, education and skills there first, or import them from a CV you already have."
        action={<Button onClick={onGoMaster}>Go to the master CV</Button>}
      />
    );
  }

  const headline = recipe.headline ?? (master.headline || profile?.headline || "");
  const personal = profile ? personalChecklist(profile, headline) : [];
  const contactCount = personal.filter((row) => row.kind === "contact").length;

  const unit = (id: string, text: string, level = 0) => (
    <label key={id} className={cn("flex items-start gap-2 py-0.5 text-[13px]", level === 1 && "pl-6 text-muted-foreground")}>
      <Checkbox className="mt-0.5" checked={!hidden.has(id)} onCheckedChange={() => toggle(id)} aria-label={text} />
      <span className="min-w-0 truncate">{text}</span>
    </label>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="space-y-5">
        {seed ? (
          <div className="flex items-center justify-between gap-2 rounded-xl bg-accent/60 px-3 py-2 text-xs text-accent-foreground">
            <span>Editing "{seed.label}"</span>
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => {
                setReplaceId(null);
                onClearSeed();
              }}
            >
              Start a new one instead
            </button>
          </div>
        ) : null}

        <Field label="Length">
          <Segmented
            size="sm"
            ariaLabel="Page limit"
            value={String(recipe.maxPages)}
            onChange={(v) => set("maxPages", Number(v) as CvRecipe["maxPages"])}
            items={[
              { id: "1", label: "1 page" },
              { id: "2", label: "2 pages" },
              { id: "0", label: "No limit" },
            ]}
          />
          <p className="text-xs text-muted-foreground">
            {recipe.maxPages === 0
              ? "Nothing is trimmed."
              : "Fitted automatically: type and spacing tighten a little first, then the least important bullets are left out."}
          </p>
        </Field>

        <div className="grid grid-cols-2 gap-4">
          <Field label="Paper">
            <Segmented
              size="sm"
              ariaLabel="Paper size"
              value={recipe.paper}
              onChange={(v) => set("paper", v)}
              items={[
                { id: "letter", label: "Letter" },
                { id: "a4", label: "A4" },
              ]}
            />
          </Field>
          <Field label="Font">
            <Segmented
              size="sm"
              ariaLabel="Font"
              value={recipe.font}
              onChange={(v) => set("font", v)}
              items={[
                { id: "sans", label: "Sans" },
                { id: "serif", label: "Serif" },
              ]}
            />
          </Field>
        </div>

        <label className="flex items-center justify-between gap-3 text-sm">
          Education first
          <Switch checked={recipe.educationFirst} onCheckedChange={(v) => set("educationFirst", v)} aria-label="Education first" />
        </label>

        <TextField
          label="Headline for this CV"
          value={recipe.headline ?? ""}
          onChange={(v) => set("headline", v || null)}
          placeholder={master.headline || "Backend engineer"}
          hint="Leave empty to use the one in your master CV."
        />

        <Field label="Summary">
          <Segmented
            size="sm"
            ariaLabel="Summary source"
            value={recipe.summaryMode}
            onChange={(v) => set("summaryMode", v)}
            items={[
              { id: "master", label: "Master" },
              { id: "custom", label: "Custom" },
              { id: "none", label: "None" },
            ]}
          />
          {recipe.summaryMode === "custom" ? (
            <Textarea rows={4} aria-label="Custom summary" value={recipe.summaryText} onChange={(e) => set("summaryText", e.target.value)} placeholder="Written for this CV only." />
          ) : null}
        </Field>

        <Field label="Personal info" hint="From your profile. Uncheck a line to leave it off this CV.">
          <div className="max-h-48 space-y-1 overflow-auto rounded-xl border border-border bg-card/50 p-2.5">
            {personal.length ? (
              personal.map((row) => unit(row.id, row.label && row.label !== row.text ? `${row.label} · ${row.text}` : row.text || row.label))
            ) : (
              <p className="px-1 py-1 text-[13px] text-muted-foreground">
                {profileNote ?? (profile ? "Add your name and contact details in Profile, then choose them here." : "Loading your profile…")}
              </p>
            )}
            {contactCount > CONTACT_LINE_LIMIT ? (
              <p className="px-1 pt-1 text-[11px] text-muted-foreground">The header prints the first {CONTACT_LINE_LIMIT} checked contact lines.</p>
            ) : null}
          </div>
        </Field>

        <Field label="Include" >
          <div className="max-h-72 space-y-1 overflow-auto rounded-xl border border-border bg-card/50 p-2.5">
            {master.experience.length ? <p className="pt-1 text-[11px] font-semibold uppercase text-muted-foreground">Experience</p> : null}
            {master.experience.map((e) => (
              <div key={e.id}>
                {unit(e.id, [e.role, e.company].filter(Boolean).join(" at ") || "Role")}
                {hidden.has(e.id) ? null : e.bullets.map((b) => unit(b.id, b.text, 1))}
              </div>
            ))}
            {master.projects.length ? <p className="pt-2 text-[11px] font-semibold uppercase text-muted-foreground">Projects</p> : null}
            {master.projects.map((p) => (
              <div key={p.id}>
                {unit(p.id, p.name || "Project")}
                {hidden.has(p.id) ? null : p.bullets.map((b) => unit(b.id, b.text, 1))}
              </div>
            ))}
            {master.education.length ? <p className="pt-2 text-[11px] font-semibold uppercase text-muted-foreground">Education</p> : null}
            {master.education.map((d) => unit(d.id, d.school || d.degree || "School"))}
            {master.skills.length ? <p className="pt-2 text-[11px] font-semibold uppercase text-muted-foreground">Skills</p> : null}
            {master.skills.map((s) => unit(s.id, s.category || s.items.join(", ")))}
            {master.certifications.length ? <p className="pt-2 text-[11px] font-semibold uppercase text-muted-foreground">Certifications</p> : null}
            {master.certifications.map((c) => unit(c.id, c.title))}
            {master.awards.length ? <p className="pt-2 text-[11px] font-semibold uppercase text-muted-foreground">Awards & activities</p> : null}
            {master.awards.map((c) => unit(c.id, c.title))}
          </div>
        </Field>
      </div>

      <div className="order-first space-y-3 lg:order-none">
        {preview ? <FitSummary report={preview.report} /> : null}

        <div className="relative max-h-[min(78vh,60rem)] overflow-auto rounded-2xl border border-border bg-muted/40">
          {preview ? (
            // Size the frame to the paper (× page count). A fixed tall iframe
            // letterboxes FitH and leaves a large empty band above the page.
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
                title="CV preview"
                src={`${preview.url}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
                className="absolute inset-0 h-full w-full border-0"
              />
            </div>
          ) : (
            <div className="flex h-96 items-center justify-center text-sm text-muted-foreground">
              {error ? null : (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" /> Building your CV…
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

        <div className="surface space-y-3 p-4">
          <TextField label="Name this CV" value={label} onChange={setLabel} placeholder="Backend roles" />
          <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
            {replaceId ? <legend className="mb-1 text-xs text-muted-foreground">When saving as new</legend> : null}
            <label className="flex items-center gap-2">
              <Checkbox checked={favourite || makeDefault} disabled={makeDefault} onCheckedChange={(c) => setFavourite(c === true)} aria-label="Add to favourites" />
              Add to favourites
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={makeDefault} onCheckedChange={(c) => setMakeDefault(c === true)} aria-label="Make it my default CV" />
              Make it my default
            </label>
          </fieldset>
          <div className="flex flex-wrap items-center gap-2">
            {replaceId ? (
              <>
                <Button onClick={() => void save(false)} disabled={saving || loading || !label.trim() || !preview}>
                  {saving ? <Loader2 className="animate-spin" /> : <Save />} Update this CV
                </Button>
                <Button variant="outline" onClick={() => void save(true)} disabled={saving || loading || !label.trim() || !preview}>
                  Save as new
                </Button>
              </>
            ) : (
              <Button onClick={() => void save(true)} disabled={saving || loading || !label.trim() || !preview}>
                {saving ? <Loader2 className="animate-spin" /> : <Save />} Save to my CVs
              </Button>
            )}
            <Button variant="ghost" onClick={download} disabled={loading || !preview}>
              <Download /> Download PDF
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
