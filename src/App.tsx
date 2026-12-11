import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, emptyProfile, profileDisplayName, type UserProfile } from "./api";
import { Dock } from "@/components/Dock";
import { Toaster } from "@/components/ui/sonner";
import { SourcesPage } from "./pages/SourcesPage";
import { PreferencesPage } from "./pages/PreferencesPage";
import { DiscoverSection } from "./pages/DiscoverSection";
import { JobsPage } from "./pages/JobsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { SettingsPage } from "./pages/SettingsPage";
import { ApplyMode } from "./pages/ApplyMode";
import { OnboardingWizard } from "./pages/OnboardingWizard";
import { cn } from "@/lib/utils";
import {
  DEFAULT_ROUTE,
  navigate,
  parseHash,
  type AppRoute,
  type DiscoverSub,
  type JobStatus,
} from "@/lib/routing";
import { slugifyHint } from "@/lib/slug";
import { useAppearance } from "@/lib/appearance";
import { PALETTES } from "@/lib/themes";
import { NAV_TARGETS, useAppShortcuts } from "@/hooks/useAppShortcuts";
import {
  CommandPalette,
  shortcutsToPalette,
  type PaletteCommand,
} from "@/components/CommandPalette";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { TourProvider, tourForSection, useTours } from "@/lib/tours";

export default function App() {
  return (
    <TourProvider>
      <AppInner />
    </TourProvider>
  );
}

function AppInner() {
  const [route, setRoute] = useState<AppRoute>(() => parseHash());
  const [bootError, setBootError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [profile, setProfile] = useState<UserProfile>(emptyProfile());
  const [jobBadge, setJobBadge] = useState(0);
  const appearance = useAppearance();
  const tours = useTours();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [scanOpenSignal, setScanOpenSignal] = useState(0);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const searchFocusRef = useRef<(() => void) | null>(null);
  const routeRef = useRef(route);
  routeRef.current = route;

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    if (!window.location.hash) navigate(DEFAULT_ROUTE);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setBooting(true);
      setBootError(null);
      try {
        const [state, jobs] = await Promise.all([
          api.profile(),
          api.jobs("inbox").catch(() => null),
        ]);
        if (cancelled) return;
        setProfile(state.profile);
        setOnboardingCompleted(state.onboardingCompleted);
        setJobBadge(jobs?.counts?.inbox ?? 0);
      } catch (err) {
        if (cancelled) return;
        setBootError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setBooting(false);
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  const go = useCallback((next: AppRoute) => {
    setRoute(next);
    navigate(next);
  }, []);

  function cycleMode() {
    const order = ["dark", "light", "system"] as const;
    const idx = order.indexOf(appearance.mode);
    appearance.setMode(order[(idx + 1) % order.length]);
  }

  const startScan = useCallback(() => {
    go({ section: "discover", sub: "scans" });
    setScanOpenSignal((n) => n + 1);
  }, [go]);

  const shortcuts = useAppShortcuts({
    route,
    go,
    openPalette: () => setPaletteOpen(true),
    openHelp: () => setHelpOpen(true),
    refresh: () => setRefreshSignal((n) => n + 1),
    cycleMode,
    focusSearch: () => searchFocusRef.current?.(),
    startScan,
  });

  const paletteCommands: PaletteCommand[] = useMemo(() => {
    const extras: PaletteCommand[] = [
      {
        id: "action-scan",
        label: "Start a scan…",
        group: "Actions",
        keywords: "new find crawl discover",
        shortcut: ["N"],
        run: startScan,
      },
      {
        id: "action-profile-cvs",
        label: "Manage my CVs",
        group: "Actions",
        keywords: "resume upload variants",
        run: () => go({ section: "profile", part: "cvs" }),
      },
      {
        id: "action-storage",
        label: "Storage usage",
        group: "Actions",
        keywords: "disk space clear cache",
        run: () => go({ section: "settings", part: "storage" }),
      },
      {
        id: "action-tour",
        label: "Take the welcome tour",
        group: "Help",
        keywords: "guide help onboarding",
        run: () => tours.start("welcome"),
      },
      {
        id: "action-tour-page",
        label: "Tour this page",
        group: "Help",
        keywords: "guide help explain",
        run: () => {
          const id = tourForSection(routeRef.current.section);
          if (id) tours.start(id);
        },
      },
      ...(["light", "dark", "system"] as const).map((mode) => ({
        id: `mode-${mode}`,
        label: `Mode: ${mode[0].toUpperCase()}${mode.slice(1)}`,
        group: "Appearance",
        run: () => appearance.setMode(mode),
      })),
      ...PALETTES.map((p) => ({
        id: `palette-${p.id}`,
        label: `Theme: ${p.label}`,
        group: "Appearance",
        keywords: p.tagline,
        run: () => appearance.setPalette(p.id),
      })),
    ];
    return shortcutsToPalette(shortcuts, extras);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcuts, startScan, go, tours.start]);

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted-foreground">
        <motion.div
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.6, repeat: Infinity }}
        >
          Loading Project X…
        </motion.div>
      </div>
    );
  }

  if (bootError && !onboardingCompleted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="max-w-md space-y-3 text-center">
          <h1 className="text-lg font-semibold">The local bridge isn't running</h1>
          <p className="text-sm text-muted-foreground">
            Project X keeps your profile on this machine. Start the bridge with{" "}
            <code className="font-mono text-xs">npm run bridge</code> or{" "}
            <code className="font-mono text-xs">npm start</code>, then reload.
          </p>
          <p className="text-xs text-destructive">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!onboardingCompleted) {
    return (
      <>
        <OnboardingWizard
          initialProfile={profile}
          onComplete={(next, opts) => {
            setProfile(next);
            setOnboardingCompleted(true);
            go(DEFAULT_ROUTE);
            if (opts?.startTour) window.setTimeout(() => tours.start("welcome"), 600);
            if (opts?.startScan) window.setTimeout(startScan, 150);
          }}
        />
        <Toaster />
      </>
    );
  }

  const displayName = profileDisplayName(profile);
  const inApply = route.section === "apply";
  const isPipeline = route.section === "pipeline";
  const wide = route.section === "discover" || route.section === "sources";

  return (
    <div className="ambient min-h-screen bg-background text-foreground">
      <main
        className={cn(
          isPipeline && "flex h-screen flex-col overflow-hidden px-5 pt-5 pb-24",
          inApply && "h-screen",
          !isPipeline &&
            !inApply &&
            cn("mx-auto px-6 pt-8 pb-32", wide ? "max-w-7xl" : "max-w-5xl"),
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={route.section}
            initial={{ opacity: 0, y: inApply ? 0 : 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: inApply ? 0 : -6 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className={cn((isPipeline || inApply) && "flex min-h-0 flex-1 flex-col")}
          >
            {route.section === "pipeline" && (
              <JobsPage
                status={route.status}
                onStatusChange={(status: JobStatus) =>
                  go({ section: "pipeline", status })
                }
                onInboxCountChange={setJobBadge}
                refreshSignal={refreshSignal}
                registerSearchFocus={(fn) => {
                  searchFocusRef.current = fn;
                }}
                onApply={(jobId) => go({ section: "apply", jobId: String(jobId) })}
                onOpenCompany={async (name) => {
                  try {
                    const res = await api.upsertCompany({ name, tracked: true });
                    go({
                      section: "sources",
                      kind: "companies",
                      slug: res.company.slug,
                    });
                  } catch {
                    go({
                      section: "sources",
                      kind: "companies",
                      slug: slugifyHint(name),
                    });
                  }
                }}
                onGoScan={startScan}
                onGoSources={() => go({ section: "sources", kind: "pages" })}
                onGoActivity={() => go({ section: "discover", sub: "activity" })}
              />
            )}
            {route.section === "discover" && (
              <DiscoverSection
                sub={route.sub}
                runId={route.sub === "run" ? route.runId : undefined}
                onSubChange={(sub: DiscoverSub) => go({ section: "discover", sub })}
                onOpenRun={(runId: string) =>
                  go({ section: "discover", sub: "run", runId })
                }
                onGoJobs={() => go(NAV_TARGETS.pipeline)}
                onInboxCountChange={setJobBadge}
                openScanSignal={scanOpenSignal}
                refreshSignal={refreshSignal}
              />
            )}
            {route.section === "sources" && (
              <SourcesPage
                kind={route.kind}
                slug={route.slug}
                onKindChange={(kind) => go({ section: "sources", kind })}
                onOpenSlug={(slug) =>
                  go({ section: "sources", kind: "companies", slug })
                }
                onClearSlug={() => go({ section: "sources", kind: "companies" })}
                refreshSignal={refreshSignal}
                registerSearchFocus={(fn) => {
                  searchFocusRef.current = fn;
                }}
              />
            )}
            {route.section === "preferences" && <PreferencesPage />}
            {route.section === "profile" && (
              <ProfilePage
                part={route.part}
                onSaved={(next) => setProfile(next)}
              />
            )}
            {route.section === "settings" && (
              <SettingsPage
                part={route.part}
                onPartChange={(part) => go({ section: "settings", part })}
                onRedoSetup={() => setOnboardingCompleted(false)}
                onReset={() => {
                  setProfile(emptyProfile());
                  setOnboardingCompleted(false);
                }}
              />
            )}
            {route.section === "apply" && (
              <ApplyMode
                jobId={route.jobId}
                onExit={() => go(NAV_TARGETS.pipeline)}
                onInboxCountChange={setJobBadge}
                onApplyNext={(jobId) =>
                  go({ section: "apply", jobId: String(jobId) })
                }
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <Dock
        visible={!inApply}
        active={route.section}
        inboxCount={jobBadge}
        displayName={displayName}
        onGo={(target) => go(NAV_TARGETS[target])}
        onPalette={() => setPaletteOpen(true)}
      />
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        commands={paletteCommands}
      />
      <ShortcutsHelp
        open={helpOpen}
        onOpenChange={setHelpOpen}
        shortcuts={shortcuts}
      />
      <Toaster />
    </div>
  );
}
