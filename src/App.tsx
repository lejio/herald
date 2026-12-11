import { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  BriefcaseBusiness,
  ChevronUp,
  Compass,
  Filter,
  History,
  Radar,
  Settings,
  User,
} from "lucide-react";
import { api, emptyProfile, profileDisplayName, type UserProfile } from "./api";
import { PortalsPage } from "./pages/PortalsPage";
import { FiltersPage } from "./pages/FiltersPage";
import { ScanSection } from "./pages/ScanSection";
import { JobsPage } from "./pages/JobsPage";
import { CompaniesPage } from "./pages/CompaniesPage";
import { ProfilePage } from "./pages/ProfilePage";
import { SettingsPage } from "./pages/SettingsPage";
import { ActivityPage } from "./pages/ActivityPage";
import { OnboardingWizard } from "./pages/OnboardingWizard";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  navigate,
  parseHash,
  type AppRoute,
  type JobStatus,
  type ScanSub,
} from "@/lib/routing";
import { slugifyHint } from "@/lib/slug";
import { useTheme } from "@/hooks/useTheme";
import { useShortcuts } from "@/hooks/useShortcuts";
import type { ShortcutDef } from "@/lib/shortcuts";
import { formatChord } from "@/lib/shortcuts";
import {
  CommandPalette,
  shortcutsToPalette,
  type PaletteCommand,
} from "@/components/CommandPalette";
import { ShortcutsHelp } from "@/components/ShortcutsHelp";
import { KbdHint } from "@/components/Kbd";
import { resolvedTheme, type Theme } from "@/lib/theme";

type MainTab =
  | "scan"
  | "jobs"
  | "companies"
  | "portals"
  | "filters"
  | "activity";

const NAV: { id: MainTab; label: string; icon: typeof Building2 }[] = [
  { id: "scan", label: "Scan", icon: Radar },
  { id: "jobs", label: "Jobs", icon: BriefcaseBusiness },
  { id: "companies", label: "Companies", icon: Compass },
  { id: "portals", label: "Portals", icon: Building2 },
  { id: "filters", label: "Filters", icon: Filter },
  { id: "activity", label: "Activity", icon: History },
];

function routeFromTab(tab: MainTab): AppRoute {
  if (tab === "scan") return { section: "scan", sub: "history" };
  if (tab === "jobs") return { section: "jobs", status: "inbox" };
  if (tab === "companies") return { section: "companies" };
  return { section: tab };
}

function isPowerSection(section: AppRoute["section"]) {
  return (
    section === "scan" ||
    section === "jobs" ||
    section === "portals" ||
    section === "activity" ||
    section === "companies"
  );
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(() => parseHash());
  const [meta, setMeta] = useState<string>("");
  const [bootError, setBootError] = useState<string | null>(null);
  const [booting, setBooting] = useState(true);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [profile, setProfile] = useState<UserProfile>(emptyProfile());
  const [jobBadge, setJobBadge] = useState(0);
  const { theme, setTheme } = useTheme();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [scanOpenSignal, setScanOpenSignal] = useState(0);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const searchFocusRef = useRef<(() => void) | null>(null);
  const goChordRef = useRef(false);
  const goTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onHash = () => setRoute(parseHash());
    window.addEventListener("hashchange", onHash);
    if (!window.location.hash) navigate({ section: "scan", sub: "history" });
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      setBooting(true);
      setBootError(null);
      try {
        const [health, state, jobs] = await Promise.all([
          api.health().catch(() => null),
          api.profile(),
          api.jobs("inbox").catch(() => null),
        ]);
        if (cancelled) return;
        setMeta(health?.dataRoot || "Bridge offline — run npm run bridge");
        setProfile(state.profile);
        setOnboardingCompleted(state.onboardingCompleted);
        setJobBadge(jobs?.counts?.inbox ?? 0);
      } catch (err) {
        if (cancelled) return;
        setBootError(err instanceof Error ? err.message : String(err));
        setMeta("Bridge offline — run npm run bridge");
      } finally {
        if (!cancelled) setBooting(false);
      }
    }
    boot();
    return () => {
      cancelled = true;
    };
  }, []);

  function go(next: AppRoute) {
    setRoute(next);
    navigate(next);
  }

  function cycleTheme() {
    const order: Theme[] = ["dark", "light", "system"];
    const idx = order.indexOf(theme);
    setTheme(order[(idx + 1) % order.length]);
  }

  const shortcuts: ShortcutDef[] = useMemo(() => {
    const nav = (label: string, id: string, keys: ShortcutDef["keys"], next: AppRoute): ShortcutDef => ({
      id,
      label,
      group: "Navigate",
      keys,
      run: () => go(next),
    });

    return [
      {
        id: "palette",
        label: "Open command palette",
        group: "General",
        keys: [{ key: "k", meta: true }],
        allowInInput: true,
        run: () => setPaletteOpen(true),
      },
      {
        id: "help",
        label: "Keyboard shortcuts",
        group: "General",
        keys: [{ key: "?" }],
        run: () => setHelpOpen(true),
      },
      {
        id: "refresh",
        label: "Refresh current view",
        group: "General",
        keys: [{ key: "r", meta: true }],
        run: () => setRefreshSignal((n) => n + 1),
      },
      {
        id: "theme",
        label: "Toggle theme",
        group: "General",
        keys: [{ key: "t", meta: true, shift: true }],
        run: cycleTheme,
      },
      {
        id: "focus-search",
        label: "Focus search",
        group: "General",
        keys: [{ key: "/" }],
        run: () => searchFocusRef.current?.(),
      },
      {
        id: "start-scan",
        label: "Start scan…",
        group: "Actions",
        keys: [{ key: "n" }],
        when: () => route.section === "scan" && route.sub !== "run",
        run: () => {
          go({ section: "scan", sub: "history" });
          setScanOpenSignal((n) => n + 1);
        },
      },
      nav("Go to Scan", "nav-scan", [{ key: "1", meta: true }], {
        section: "scan",
        sub: "history",
      }),
      nav("Go to Jobs", "nav-jobs", [{ key: "2", meta: true }], {
        section: "jobs",
        status: "inbox",
      }),
      nav("Go to Companies", "nav-companies", [{ key: "3", meta: true }], {
        section: "companies",
      }),
      nav("Go to Portals", "nav-portals", [{ key: "4", meta: true }], {
        section: "portals",
      }),
      nav("Go to Filters", "nav-filters", [{ key: "5", meta: true }], {
        section: "filters",
      }),
      nav("Go to Activity", "nav-activity", [{ key: "7", meta: true }], {
        section: "activity",
      }),
      nav("Go to Profile", "nav-profile", [{ key: "6", meta: true }], {
        section: "profile",
      }),
      nav("Go to Settings", "nav-settings", [{ key: ",", meta: true }], {
        section: "settings",
      }),
    ];
  }, [route, theme]);

  // g-then-key navigation (Linear-style)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      const t = e.target;
      if (
        t instanceof HTMLElement &&
        (t.isContentEditable ||
          ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (goChordRef.current) {
        goChordRef.current = false;
        if (goTimerRef.current) window.clearTimeout(goTimerRef.current);
        const map: Record<string, AppRoute> = {
          s: { section: "scan", sub: "history" },
          j: { section: "jobs", status: "inbox" },
          c: { section: "companies" },
          p: { section: "portals" },
          f: { section: "filters" },
          a: { section: "activity" },
          u: { section: "profile" },
          ",": { section: "settings" },
        };
        const next = map[e.key.toLowerCase()];
        if (next) {
          e.preventDefault();
          go(next);
        }
        return;
      }

      if (e.key.toLowerCase() === "g" && !e.shiftKey) {
        goChordRef.current = true;
        goTimerRef.current = window.setTimeout(() => {
          goChordRef.current = false;
        }, 800);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (goTimerRef.current) window.clearTimeout(goTimerRef.current);
    };
  }, []);

  useShortcuts(shortcuts);

  const paletteCommands: PaletteCommand[] = useMemo(() => {
    const extras: PaletteCommand[] = [
      {
        id: "action-scan",
        label: "Start scan…",
        group: "Actions",
        keywords: "new find crawl",
        shortcut: ["N"],
        run: () => {
          go({ section: "scan", sub: "history" });
          setScanOpenSignal((n) => n + 1);
        },
      },
      {
        id: "action-jobs",
        label: "Open jobs inbox",
        group: "Actions",
        keywords: "triage pipeline",
        run: () => go({ section: "jobs", status: "inbox" }),
      },
      {
        id: "action-theme-dark",
        label: "Theme: Dark",
        group: "Appearance",
        run: () => setTheme("dark"),
      },
      {
        id: "action-theme-light",
        label: "Theme: Light",
        group: "Appearance",
        run: () => setTheme("light"),
      },
      {
        id: "action-theme-system",
        label: "Theme: System",
        group: "Appearance",
        run: () => setTheme("system"),
      },
    ];
    return shortcutsToPalette(shortcuts, extras);
  }, [shortcuts]);

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-xs text-muted-foreground">
        Loading…
      </div>
    );
  }

  if (bootError && !onboardingCompleted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="max-w-md space-y-3 text-center">
          <h1 className="text-base font-medium">Bridge unavailable</h1>
          <p className="text-sm text-muted-foreground">
            Project X needs the local bridge to store your profile. Start it
            with <code className="font-mono text-xs">npm run bridge</code> or{" "}
            <code className="font-mono text-xs">npm start</code>, then reload.
          </p>
          <p className="text-xs text-destructive">{bootError}</p>
        </div>
      </div>
    );
  }

  if (!onboardingCompleted) {
    return (
      <OnboardingWizard
        initialProfile={profile}
        onComplete={(next) => {
          setProfile(next);
          setOnboardingCompleted(true);
          go({ section: "scan", sub: "history" });
        }}
      />
    );
  }

  const displayName = profileDisplayName(profile);
  const activeTab: MainTab | "profile" | "settings" =
    route.section === "profile" || route.section === "settings"
      ? route.section
      : route.section;
  const power = isPowerSection(route.section);
  const themeLabel = resolvedTheme(theme);

  return (
    <div
      className={cn(
        "flex bg-background text-foreground",
        // Jobs is a fixed-viewport split view: only its panes scroll (lg+).
        route.section === "jobs"
          ? "min-h-screen lg:h-screen lg:overflow-hidden"
          : "min-h-screen",
      )}
    >
      <aside className="sticky top-0 flex h-screen w-44 shrink-0 flex-col border-r border-sidebar-border bg-sidebar px-2 py-3">
        <div className="mb-4 px-2">
          <div className="text-xs font-semibold tracking-tight">Project X</div>
          <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
            operator
          </div>
        </div>
        <nav className="flex flex-col gap-px" aria-label="Primary">
          {NAV.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => go(routeFromTab(id))}
              className={cn(
                "group flex items-center gap-2 rounded-md px-2 py-1.5 text-xs transition-colors",
                activeTab === id
                  ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-[inset_2px_0_0_var(--status-rail)]"
                  : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
              )}
            >
              <Icon className="size-3.5 shrink-0 opacity-80" />
              <span className="flex-1 text-left">{label}</span>
              {id === "jobs" && jobBadge > 0 ? (
                <span className="rounded bg-muted px-1 font-mono text-[10px] tabular-nums text-foreground/80">
                  {jobBadge}
                </span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="mt-auto space-y-2 pt-3">
          <DropdownMenu>
            <DropdownMenuTrigger
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors outline-none",
                activeTab === "profile" || activeTab === "settings"
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
              )}
            >
              <User className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{displayName}</span>
              <ChevronUp className="size-3 shrink-0 opacity-60" />
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-48">
              <DropdownMenuItem onClick={() => go({ section: "profile" })}>
                <User className="size-3.5" />
                Profile
                <DropdownMenuShortcut>⌘6</DropdownMenuShortcut>
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => go({ section: "settings" })}>
                <Settings className="size-3.5" />
                Settings
                <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            className="flex w-full items-center justify-between rounded-md border border-border/70 bg-background/40 px-2 py-1.5 text-left text-[10px] text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground"
          >
            <span>Commands</span>
            <KbdHint keys={formatChord({ key: "k", meta: true })} />
          </button>
          <div className="truncate px-2 font-mono text-[9px] text-muted-foreground/80">
            {themeLabel} · {meta}
          </div>
        </div>
      </aside>
      <main
        className={cn(
          "min-w-0 flex-1 overflow-x-hidden",
          route.section === "jobs" && "lg:h-screen lg:overflow-y-hidden",
        )}
      >
        <div
          className={cn(
            "mx-auto px-4 py-4 sm:px-5",
            power ? "max-w-none" : "max-w-5xl",
            route.section === "jobs" && "lg:flex lg:h-full lg:min-h-0 lg:flex-col",
          )}
        >
          {route.section === "scan" && (
            <ScanSection
              sub={route.sub}
              runId={route.sub === "run" ? route.runId : undefined}
              onSubChange={(sub: ScanSub) => go({ section: "scan", sub })}
              onOpenRun={(runId: string) =>
                go({ section: "scan", sub: "run", runId })
              }
              onGoJobs={() => go({ section: "jobs", status: "inbox" })}
              onInboxCountChange={setJobBadge}
              openScanSignal={scanOpenSignal}
              refreshSignal={refreshSignal}
            />
          )}
          {route.section === "jobs" && (
            <JobsPage
              status={route.status}
              onStatusChange={(status: JobStatus) =>
                go({ section: "jobs", status })
              }
              onInboxCountChange={setJobBadge}
              refreshSignal={refreshSignal}
              registerSearchFocus={(fn) => {
                searchFocusRef.current = fn;
              }}
              onOpenCompany={async (name) => {
                try {
                  const res = await api.upsertCompany({
                    name,
                    tracked: true,
                  });
                  go({ section: "companies", slug: res.company.slug });
                } catch {
                  go({
                    section: "companies",
                    slug: slugifyHint(name),
                  });
                }
              }}
              onGoScan={() => {
                go({ section: "scan", sub: "history" });
                setScanOpenSignal((n) => n + 1);
              }}
              onGoPortals={() => go({ section: "portals" })}
              onGoActivity={() => go({ section: "activity" })}
            />
          )}
          {route.section === "companies" && (
            <CompaniesPage
              slug={route.slug}
              onOpenSlug={(slug) => go({ section: "companies", slug })}
              onClearSlug={() => go({ section: "companies" })}
            />
          )}
          {route.section === "portals" && (
            <PortalsPage
              refreshSignal={refreshSignal}
              registerSearchFocus={(fn) => {
                searchFocusRef.current = fn;
              }}
            />
          )}
          {route.section === "filters" && <FiltersPage />}
          {route.section === "activity" && (
            <ActivityPage refreshSignal={refreshSignal} />
          )}
          {route.section === "profile" && (
            <ProfilePage onSaved={(next) => setProfile(next)} />
          )}
          {route.section === "settings" && (
            <SettingsPage
              theme={theme}
              onThemeChange={setTheme}
              onRedoSetup={() => {
                setOnboardingCompleted(false);
              }}
            />
          )}
        </div>
      </main>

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
    </div>
  );
}
