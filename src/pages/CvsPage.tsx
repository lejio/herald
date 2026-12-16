import { useCallback, useEffect, useState } from "react";
import { FileText, Hammer, Layers, Pencil, Eye } from "lucide-react";
import { api, type CvInfo, type CvRecipe, type MasterCv } from "@/api";
import { CvStudio, type StudioSeed } from "@/components/cvs/CvStudio";
import { ImportFromCv } from "@/components/cvs/ImportFromCv";
import { MasterCvPreview } from "@/components/cvs/MasterCvPreview";
import { MasterEditor } from "@/components/cvs/MasterEditor";
import { PageHeader } from "@/components/PageHeader";
import { CvLibrary, useCvs } from "@/components/profile/CvLibrary";
import { SaveBadge } from "@/components/SaveBadge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useAutosave } from "@/hooks/useAutosave";
import { navigate, type CvPart } from "@/lib/routing";

const TAB_LABEL: Record<CvPart, string> = {
  favourites: "Favourites",
  master: "Master CV",
  studio: "Studio",
};

type MasterLoad = { master: MasterCv; rev: string; recipe: CvRecipe };

/**
 * Everything about CVs in one place: the ones you apply with (favourites), the
 * master record they are all built from, and the studio that builds them.
 */
export function CvsPage({ part = "favourites", embedded = false }: { part?: CvPart; embedded?: boolean }) {
  const { cvs, setCvs, error, setError } = useCvs();
  const [loaded, setLoaded] = useState<MasterLoad | null>(null);
  const [master, setMaster] = useState<MasterCv | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [seed, setSeed] = useState<StudioSeed | null>(null);
  const [editingMaster, setEditingMaster] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .cvMaster()
      .then((s) => {
        if (!live) return;
        setLoaded({ master: s.master, rev: s.rev, recipe: s.recipe });
        setMaster(s.master);
      })
      .catch((e) => live && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, []);

  const [rev, setRev] = useState<string | null>(null);
  const currentRev = rev ?? loaded?.rev ?? null;

  const autosave = useAutosave<MasterCv>(async (m) => {
    const res = await api.saveCvMaster(m);
    setRev(res.rev);
  });
  const { schedule, flush } = autosave;

  const refreshSource = useCallback(async () => {
    const [state, library] = await Promise.all([api.cvMaster(), api.cvs()]);
    setLoaded({ master: state.master, rev: state.rev, recipe: state.recipe });
    setMaster(state.master);
    setRev(state.rev);
    setCvs(library.cvs);
    return library.cvs;
  }, [setCvs]);

  // External edits can happen while this page stays mounted. Refresh the
  // library and master when the user returns, without replacing an open draft.
  useEffect(() => {
    if (editingMaster || autosave.status === "dirty" || autosave.status === "saving" || autosave.status === "error") return;
    const onFocus = () => void refreshSource().catch((e) => setError(e instanceof Error ? e.message : String(e)));
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [editingMaster, autosave.status, refreshSource, setError]);

  const edit = useCallback(
    (next: MasterCv) => {
      setMaster(next);
      schedule(next);
    },
    [schedule],
  );

  const ensureSaved = useCallback(async () => {
    await flush();
  }, [flush]);

  const go = (p: CvPart) => navigate({ section: "cvs", part: p });

  async function openStudio() {
    try {
      await flush();
      await refreshSource();
      setLoadError(null);
      go("studio");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const favouriteCount = cvs?.filter((c) => c.favourite).length ?? 0;

  async function editInStudio(cv: CvInfo) {
    try {
      await flush();
      const latest = (await refreshSource()).find((item) => item.id === cv.id);
      const recipe = latest?.origin?.recipe as CvRecipe | undefined;
      if (!latest || !recipe) throw new Error("This CV changed or is no longer available. Reopen it from favourites.");
      setSeed({ cvId: latest.id, label: latest.label, recipe });
      setLoadError(null);
      go("studio");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const masterToolbar = master ? (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <p className="max-w-md text-sm text-muted-foreground">
        {editingMaster
          ? "Everything about your career, written once. CVs in the studio are built from this, so rebuild saved CVs after making changes. Contact details come from Details."
          : "Your full career record as a PDF. Studio builds shorter versions from this. Edit career facts here; contact details come from Details."}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <ImportFromCv
          cvs={cvs ?? []}
          hasContent={master.experience.length + master.education.length + master.skills.length + master.projects.length > 0}
          onImport={edit}
        />
        {editingMaster ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditingMaster(false)}>
            <Eye /> Preview
          </Button>
        ) : (
          <Button type="button" variant="outline" size="sm" onClick={() => setEditingMaster(true)}>
            <Pencil /> Edit
          </Button>
        )}
      </div>
    </div>
  ) : null;

  return (
    <div>
      <PageHeader
        title={embedded ? "Master CV" : "CVs"}
        description={embedded ? "Edit your headline, summary, experience, education and skills here. Applications use these same career facts." : "Build application documents from your master CV and keep your favourites here."}
        actions={
          part === "master" ? <SaveBadge status={autosave.status} error={autosave.error} /> : undefined
        }
      />

      {!embedded && <div className="mb-6" data-tour="cvs-tabs">
        <Segmented<CvPart>
          ariaLabel="CV sections"
          value={part}
          onChange={(p) => p === "studio" ? void openStudio() : go(p)}
          items={[
            { id: "favourites", label: TAB_LABEL.favourites, icon: <FileText className="size-3.5" />, badge: favouriteCount },
            { id: "master", label: TAB_LABEL.master, icon: <Layers className="size-3.5" /> },
            { id: "studio", label: TAB_LABEL.studio, icon: <Hammer className="size-3.5" /> },
          ]}
        />
      </div>}

      <div data-tour="cvs-main">
        {part === "favourites" ? (
          <CvLibrary
            cvs={cvs}
            setCvs={setCvs}
            error={error}
            setError={setError}
            masterRev={currentRev}
            onEditInStudio={(cv) => void editInStudio(cv)}
            onOpenStudio={() => void openStudio()}
          />
        ) : loadError ? (
          <p className="text-sm text-destructive" role="alert">
            {loadError}
          </p>
        ) : !master || !loaded ? (
          <p className="text-sm text-muted-foreground">Loading your master CV…</p>
        ) : part === "master" ? (
          editingMaster ? (
            <MasterEditor master={master} onChange={edit} toolbar={masterToolbar} />
          ) : (
            <MasterCvPreview master={master} baseRecipe={loaded.recipe} toolbar={masterToolbar} />
          )
        ) : (
          <CvStudio
            key={seed?.cvId ?? "new"}
            master={master}
            baseRecipe={loaded.recipe}
            seed={seed}
            ensureSaved={ensureSaved}
            onSaved={setCvs}
            onGoMaster={() => go("master")}
            onClearSeed={() => setSeed(null)}
            onRefreshSource={refreshSource}
          />
        )}
      </div>
    </div>
  );
}
