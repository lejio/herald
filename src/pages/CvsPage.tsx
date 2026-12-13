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
export function CvsPage({ part = "favourites" }: { part?: CvPart }) {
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

  const favouriteCount = cvs?.filter((c) => c.favourite).length ?? 0;

  function editInStudio(cv: CvInfo) {
    const recipe = cv.origin?.recipe as CvRecipe | undefined;
    if (recipe) setSeed({ cvId: cv.id, label: cv.label, recipe });
    go("studio");
  }

  const masterToolbar = master ? (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <p className="max-w-md text-sm text-muted-foreground">
        {editingMaster
          ? "Everything about your career, written once. CVs in the studio are built from this, so a fix here reaches all of them. Contact details come from your Profile."
          : "Your full career record as a PDF. Studio builds shorter versions from this. Contact details come from your Profile."}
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
        title="CVs"
        description="Keep your facts in one master CV, build one-page versions from it, and mark the ones you apply with as favourites."
        actions={
          part === "master" ? <SaveBadge status={autosave.status} error={autosave.error} /> : undefined
        }
      />

      <div className="mb-6" data-tour="cvs-tabs">
        <Segmented<CvPart>
          ariaLabel="CV sections"
          value={part}
          onChange={go}
          items={[
            { id: "favourites", label: TAB_LABEL.favourites, icon: <FileText className="size-3.5" />, badge: favouriteCount },
            { id: "master", label: TAB_LABEL.master, icon: <Layers className="size-3.5" /> },
            { id: "studio", label: TAB_LABEL.studio, icon: <Hammer className="size-3.5" /> },
          ]}
        />
      </div>

      <div data-tour="cvs-main">
        {part === "favourites" ? (
          <CvLibrary
            cvs={cvs}
            setCvs={setCvs}
            error={error}
            setError={setError}
            masterRev={currentRev}
            onEditInStudio={editInStudio}
            onOpenStudio={() => go("studio")}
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
            master={master}
            baseRecipe={loaded.recipe}
            seed={seed}
            ensureSaved={ensureSaved}
            onSaved={setCvs}
            onGoMaster={() => go("master")}
            onClearSeed={() => setSeed(null)}
          />
        )}
      </div>
    </div>
  );
}
