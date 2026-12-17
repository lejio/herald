import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, emptyProfile, profileDisplayName, type BackupRestore, type UserProfile } from "./api";
import { BrandMark } from "@/components/BrandMark";
import { Dock } from "@/components/Dock";
import { Toaster } from "@/components/ui/sonner";
import { SourcesPage } from "./pages/SourcesPage";
import { DiscoverSection } from "./pages/DiscoverSection";
import { JobsPage } from "./pages/JobsPage";
import { CvsPage } from "./pages/CvsPage";
import { ProfilePage } from "./pages/ProfilePage";
import { SettingsPage } from "./pages/SettingsPage";
import { ApplyMode } from "./pages/ApplyMode";
import { OnboardingWizard } from "./pages/OnboardingWizard";
import { HomeCover, type HomeQuickLink } from "./pages/HomeCover";
import { cn } from "@/lib/utils";
import {
  DEFAULT_CONTENT_ROUTE,
  DEFAULT_ROUTE,
  navigate,
  parseHash,
  type AppRoute,
  type DiscoverSub,
  type JobStatus,
} from "@/lib/routing";
import { slugifyHint } from "@/lib/slug";
import { useAppearance } from "@/lib/appearance";
import { restoreBackupPreferences } from "@/lib/backup-preferences";
import { NAV_TARGETS, useAppShortcuts } from "@/hooks/useAppShortcuts";
import { useIdleCover } from "@/hooks/useIdleCover";
import {
  CommandPalette,
  shortcutsToPalette,
  type PaletteCommand,
} from "@/components/CommandPalette";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { TourProvider, tourForSection, useTourNavigation, useTours } from "@/lib/tours";
import { AssistantProvider } from "@/components/assistant/AssistantProvider";
import { AssistantMount } from "@/components/assistant/AssistantMount";
import { FocusedApplyFab } from "@/components/FocusedApplyFab";
import { startUiMcpBridge } from "@/lib/ui-mcp-bridge";
import { isTauriApp } from "@/lib/native-apply";
import {
  clearApplyRun,
  applyRunKind,
  createApplyRun,
  loadApplyRun,
  saveApplyRun,
  type ApplyRun,
  type ApplyRunKind,
} from "@/lib/apply-run";

function initialContentRoute(): AppRoute {
  const initial = parseHash();
  return initial.section === "home" ? DEFAULT_CONTENT_ROUTE : initial;
}

function reopenAfterRestore(result: BackupRestore) {
  restoreBackupPreferences(result.ui);
  clearApplyRun();
  window.location.reload();
}

export default function App() {
  return (
    <TourProvider>
      <AppInner />
    </TourProvider>
  );
}

function AppInner() {
  const [route, setRoute] = useState<AppRoute>(() => parseHash());
  const [contentRoute, setContentRoute] = useState<AppRoute>(initialContentRoute);
  const [bootError, setBootError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [profile, setProfile] = useState<UserProfile>(emptyProfile());
  const [jobBadge, setJobBadge] = useState(0);
  const [readyCount, setReadyCount] = useState(0);
  const [applyRun, setApplyRun] = useState<ApplyRun | null>(() => loadApplyRun());
  const appearance = useAppearance();
  const tours = useTours();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [scanOpenSignal, setScanOpenSignal] = useState(0);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const searchFocusRef = useRef<(() => void) | null>(null);
  const assistantToggleRef = useRef<(() => void) | null>(null);
  const routeRef = useRef(route);
  routeRef.current = route;
  const contentRouteRef = useRef(contentRoute);
  contentRouteRef.current = contentRoute;

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    if (!window.location.hash) navigate(DEFAULT_ROUTE);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    if (route.section !== "home") setContentRoute(route);
  }, [route]);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setBooting(true);
      setBootError(null);
      // On first launch, allow time for the background service to initialize.
      const attempts = 20;
      let lastErr: unknown = null;
      for (let i = 0; i < attempts; i++) {
        try {
          const [state, jobs] = await Promise.all([
            api.profile(),
            api.jobs().catch(() => null),
          ]);
          if (cancelled) return;
          setProfile(state.profile);
          setOnboardingCompleted(Boolean(state.onboardingCompleted));
          setJobBadge(jobs?.counts?.inbox ?? 0);
          setReadyCount(jobs?.counts?.ready ?? 0);
          setBootError(null);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (cancelled) return;
          if (i < attempts - 1) {
            await new Promise((r) => setTimeout(r, 250));
          }
        }
      }
      if (cancelled) return;
      if (lastErr) {
        setBootError(lastErr instanceof Error ? lastErr.message : String(lastErr));
      }
      setBooting(false);
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  const inApply =
    route.section === "apply" || contentRoute.section === "apply";
  const idleEnabled =
    !booting && onboardingCompleted && !inApply;
  const { visible: idleVisible, dismiss: dismissIdle } = useIdleCover({
    enabled: idleEnabled,
    paused: paletteOpen || helpOpen,
  });

  const coverVisible = idleVisible || route.section === "home";

  const go = useCallback(
    (next: AppRoute) => {
      if (next.section !== "home") dismissIdle();
      setRoute(next);
      navigate(next);
    },
    [dismissIdle],
  );
  useTourNavigation(go);

  // Sync live page + apply context to the bridge for the MCP server, and run
  // navigate/apply commands enqueued from Cursor chat.
  const mcpPushRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (booting || !onboardingCompleted) return;
    const handles = startUiMcpBridge({
      getRoute: () => contentRouteRef.current,
      go,
    });
    mcpPushRef.current = handles.pushNow;
    return () => {
      mcpPushRef.current = null;
      handles.stop();
    };
  }, [booting, onboardingCompleted, go]);

  useEffect(() => {
    mcpPushRef.current?.();
  }, [contentRoute]);

  const dismissCover = useCallback(() => {
    dismissIdle();
    if (routeRef.current.section === "home") {
      const back = contentRouteRef.current;
      const next = back.section === "home" ? DEFAULT_CONTENT_ROUTE : back;
      setRoute(next);
      navigate(next);
    }
  }, [dismissIdle]);

  useEffect(() => {
    if (!coverVisible) return;
    let cancelled = false;
    api
      .jobs("inbox")
      .then((res) => {
        if (!cancelled) setJobBadge(res.counts?.inbox ?? 0);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [coverVisible]);

  function cycleMode() {
    const order = ["dark", "light", "system"] as const;
    const idx = order.indexOf(appearance.mode);
    appearance.setMode(order[(idx + 1) % order.length]);
  }

  const startScan = useCallback(() => {
    go({ section: "discover", sub: "scans" });
    setScanOpenSignal((n) => n + 1);
  }, [go]);

  const endApplyRun = useCallback(() => {
    clearApplyRun();
    setApplyRun(null);
  }, []);

  const beginFocusedApply = useCallback(
    (jobIds: number[], kind: ApplyRunKind = "focused") => {
      try {
        const run = createApplyRun(jobIds, kind);
        saveApplyRun(run);
        setApplyRun(run);
        go({ section: "apply", jobId: String(run.jobIds[0]) });
      } catch {
        go({
          section: "pipeline",
          status: kind === "selected" ? "inbox" : "ready",
        });
      }
    },
    [go],
  );

  const startApplying = useCallback(async () => {
    try {
      const res = await api.jobs("ready");
      setJobBadge(res.counts?.inbox ?? 0);
      setReadyCount(res.counts?.ready ?? 0);
      const ids = res.jobs
        .filter((j) => (j.status ?? "inbox") === "ready" && j.id != null)
        .map((j) => j.id!);
      if (ids.length > 0) {
        beginFocusedApply(ids);
      } else {
        go({ section: "pipeline", status: "ready" });
      }
    } catch {
      go({ section: "pipeline", status: "ready" });
    }
  }, [go, beginFocusedApply]);

  useEffect(() => {
    if (booting || !onboardingCompleted || !isTauriApp()) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event")])
      .then(async ([{ invoke }, { listen }]) => {
        if (disposed) return;
        const deliver = async () => {
          if (disposed) return;
          const action = await invoke<"inbox" | "focused-apply" | null>("take_menu_bar_action");
          if (disposed) return;
          if (action === "inbox") {
            go({ section: "pipeline", status: "inbox" });
            setRefreshSignal((n) => n + 1);
          } else if (action === "focused-apply") {
            await startApplying();
          }
        };
        const stop = await listen("menu-bar-action", () => void deliver().catch(() => {}));
        if (disposed) {
          stop();
          return;
        }
        unlisten = stop;
        // Handle clicks made while the webview was booting or onboarding.
        await deliver();
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [booting, onboardingCompleted, go, startApplying]);

  const onHomeNavigate = useCallback(
    (target: HomeQuickLink) => {
      go(NAV_TARGETS[target]);
    },
    [go],
  );

  const shortcuts = useAppShortcuts({
    route: contentRoute,
    go,
    openPalette: () => setPaletteOpen(true),
    openHelp: () => setHelpOpen(true),
    refresh: () => setRefreshSignal((n) => n + 1),
    cycleMode,
    focusSearch: () => searchFocusRef.current?.(),
    startScan,
    toggleAssistant: () => assistantToggleRef.current?.(),
  });

  const paletteCommands: PaletteCommand[] = useMemo(() => {
    const extras: PaletteCommand[] = [
      {
        id: "action-home",
        label: "Show home cover",
        group: "Actions",
        keywords: "idle clock screensaver cover",
        run: () => go({ section: "home" }),
      },
      {
        id: "action-scan",
        label: "Start a scan…",
        group: "Actions",
        keywords: "new find crawl discover",
        shortcut: ["N"],
        run: startScan,
      },
      {
        id: "action-memory",
        label: "View assistant memory",
        group: "Actions",
        keywords: "ai remember learned",
        run: () => go({ section: "profile", part: "memory" }),
      },
      {
        id: "action-profile-cvs",
        label: "Manage my CVs",
        group: "Actions",
        keywords: "resume upload variants",
        run: () => go({ section: "cvs" }),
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
          const id = tourForSection(contentRouteRef.current.section);
          if (id) tours.start(id);
        },
      },
      ...(["light", "dark", "system"] as const).map((mode) => ({
        id: `mode-${mode}`,
        label: `Mode: ${mode[0].toUpperCase()}${mode.slice(1)}`,
        group: "Appearance",
        run: () => appearance.setMode(mode),
      })),
    ];
    return shortcutsToPalette(shortcuts, extras);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortcuts, startScan, go, tours.start]);

  if (booting) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background text-sm text-muted-foreground">
        <BrandMark size={48} className="rounded-xl" alt="" />
        <motion.div
          animate={{ opacity: [0.4, 1, 0.4] }}
          transition={{ duration: 1.6, repeat: Infinity }}
        >
          Loading Herald…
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
            Herald keeps your profile on this machine and starts its local service
            when the app opens. Quit Herald and open it again. If this keeps
            happening, reinstall from the DMG or set{" "}
            <code className="text-xs">HERALD_NODE_BIN</code> to a working Node
            22.13+ binary.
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
          onRestored={reopenAfterRestore}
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
  const page = contentRoute;
  const isHomeRoute = route.section === "home";
  const pageInApply = page.section === "apply";
  const isPipeline = page.section === "pipeline";
  const wide =
    page.section === "discover" ||
    page.section === "sources" ||
    (page.section === "cvs" && page.part === "studio");

  return (
    <AssistantProvider route={page} go={go} onProfileSaved={(next) => setProfile(next)}>
    <div className="ambient min-h-screen bg-background text-foreground">
      {!isHomeRoute ? <main
        className={cn(
          isPipeline && "flex h-screen flex-col overflow-hidden px-5 pt-5 pb-24",
          // Same flex height chain as pipeline so the embedded apply webview
          // tracks window resize vertically.
          pageInApply && "flex h-screen flex-col overflow-hidden",
          !isPipeline &&
            !pageInApply &&
            cn("mx-auto px-6 pt-8 pb-32", wide ? "max-w-7xl" : "max-w-5xl"),
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={page.section}
            initial={{ opacity: 0, y: pageInApply ? 0 : 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: pageInApply ? 0 : -6 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className={cn(
              (isPipeline || pageInApply) && "flex h-full min-h-0 flex-1 flex-col",
            )}
          >
            {page.section === "pipeline" && (
              <JobsPage
                status={page.status}
                onStatusChange={(status: JobStatus) =>
                  go({ section: "pipeline", status })
                }
                onInboxCountChange={setJobBadge}
                onReadyCountChange={setReadyCount}
                refreshSignal={refreshSignal}
                registerSearchFocus={(fn) => {
                  searchFocusRef.current = fn;
                }}
                onApply={(jobId) => {
                  endApplyRun();
                  go({ section: "apply", jobId: String(jobId) });
                }}
                onFocusedApply={beginFocusedApply}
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
            {page.section === "discover" && (
              <DiscoverSection
                sub={page.sub}
                runId={page.sub === "run" ? page.runId : undefined}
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
            {page.section === "sources" && (
              <SourcesPage
                kind={page.kind}
                slug={page.slug}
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
            {page.section === "cvs" && <CvsPage part={page.part} />}
            {page.section === "profile" && <ProfilePage part={page.part} onSaved={setProfile} />}
            {page.section === "settings" && (
              <SettingsPage
                part={page.part}
                onRestored={reopenAfterRestore}
                onPartChange={(part) => go({ section: "settings", part })}
                onRedoSetup={() => setOnboardingCompleted(false)}
                onReset={() => {
                  setProfile(emptyProfile());
                  setOnboardingCompleted(false);
                }}
              />
            )}
            {page.section === "apply" && (
              <ApplyMode
                jobId={page.jobId}
                applyRun={applyRun}
                onExit={() => {
                  endApplyRun();
                  go(
                    applyRun
                      ? {
                          section: "pipeline",
                          status:
                            applyRunKind(applyRun) === "selected"
                              ? "inbox"
                              : "ready",
                        }
                      : NAV_TARGETS.pipeline,
                  );
                }}
                onInboxCountChange={setJobBadge}
                onApplyNext={(jobId) =>
                  go({ section: "apply", jobId: String(jobId) })
                }
                onRunComplete={() => {
                  endApplyRun();
                  void api.jobs().then((res) => {
                    setJobBadge(res.counts?.inbox ?? 0);
                    setReadyCount(res.counts?.ready ?? 0);
                  }).catch(() => {});
                }}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main> : null}

      <Dock
        visible={!pageInApply && !coverVisible}
        active={page.section}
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
      {!coverVisible && !pageInApply ? (
        <FocusedApplyFab
          count={readyCount}
          onClick={() => void startApplying()}
        />
      ) : null}
      {!coverVisible ? (
        <AssistantMount
          toggleRef={assistantToggleRef}
          onOpenAiSettings={() => go({ section: "settings", part: "ai" })}
          onOpenMemory={() => go({ section: "profile", part: "memory" })}
        />
      ) : null}
      <HomeCover
        visible={coverVisible}
        readyCount={readyCount}
        displayName={displayName}
        onDismiss={dismissCover}
        onStartApplying={() => void startApplying()}
        onNavigate={onHomeNavigate}
      />
      <Toaster />
    </div>
    </AssistantProvider>
  );
}
