import { SaveBadge } from "@/components/SaveBadge";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { motion } from "motion/react";
import { api, emptyProfile, profileDisplayName, type UserProfile } from "@/api";
import { PageHeader } from "@/components/PageHeader";
import {
  AnswersSection,
  AuthorizationSection,
  BackgroundSection,
  BasicsSection,
  ContactSection,
  LinksSection,
  SelfIdSection,
} from "@/components/profile/ProfileSections";
import { MemorySection } from "@/components/profile/MemorySection";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useAutosave } from "@/hooks/useAutosave";
import { useDataChanged } from "@/lib/data-events";
import {
  initials,
  profileChecklist,
  profileCompleteness,
} from "@/lib/profile-completeness";
import {
  navigate,
  PROFILE_SECTIONS,
  type ProfileSection,
} from "@/lib/routing";
import { cn } from "@/lib/utils";

const SECTION_LABELS: Record<ProfileSection, string> = {
  basics: "Basics",
  contact: "Contact",
  links: "Links",
  authorization: "Work authorization",
  background: "Background",
  selfid: "Self-ID",
  answers: "Answers",
  memory: "Memory",
};

/** Map a server validation message to the field it's about. */
export function errorField(message: string): string | null {
  const m = message.toLowerCase();
  if (m.startsWith("profile name")) return "profileName";
  if (m.startsWith("email")) return "email";
  for (const k of ["website", "portfolio", "linkedin", "github"]) {
    if (m.startsWith(k)) return k;
  }
  if (m.startsWith("authorization expiry")) return "expiry";
  if (m.startsWith("authorization start")) return "startDate";
  return null;
}

function Ring({ value }: { value: number }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-16 shrink-0" aria-label={`Profile ${value}% complete`}>
      <svg viewBox="0 0 64 64" className="size-16 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-muted" />
        <motion.circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          className="stroke-primary"
          strokeDasharray={c}
          initial={false}
          animate={{ strokeDashoffset: c * (1 - value / 100) }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-semibold tabular-nums">
        {value}%
      </span>
    </div>
  );
}

type Props = {
  part?: ProfileSection;
  onSaved?: (profile: UserProfile) => void;
};

export function ProfilePage({ part, onSaved }: Props) {
  const [profile, setProfile] = useState<UserProfile>(emptyProfile());
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [active, setActive] = useState<ProfileSection>(part ?? "basics");
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const { status, error, schedule, cancel } = useAutosave<UserProfile>(async (value) => {
    const state = await api.updateProfile(value);
    onSavedRef.current?.(state.profile);
  });

  useEffect(() => {
    api
      .profile()
      .then((state) => {
        setProfile(state.profile);
        setLoaded(true);
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);

  // The assistant saved something to the profile: show it live.
  useDataChanged("profile", () => {
    cancel();
    api
      .profile()
      .then((state) => setProfile(state.profile))
      .catch(() => {});
  });

  const onChange = useCallback(
    (next: UserProfile) => {
      setProfile(next);
      schedule(next);
    },
    [schedule],
  );

  // Scroll to the section named in the route.
  useEffect(() => {
    if (!loaded || !part) return;
    document
      .getElementById(`profile-${part}`)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    setActive(part);
  }, [part, loaded]);

  // Scroll-spy for the pill row.
  useEffect(() => {
    if (!loaded) return;
    const els = PROFILE_SECTIONS.map((s) => document.getElementById(`profile-${s}`)).filter(
      (e): e is HTMLElement => e != null,
    );
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) {
          setActive(visible.target.id.replace("profile-", "") as ProfileSection);
        }
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [loaded]);

  const errors = useMemo(() => {
    const out: Record<string, string> = {};
    if (status === "error" && error) {
      const f = errorField(error);
      if (f) out[f] = error;
    }
    return out;
  }, [status, error]);

  const completeness = profileCompleteness(profile);
  const missing = profileChecklist(profile).filter((i) => !i.done);
  const name = profileDisplayName(profile);

  if (loadError) {
    return (
      <p className="text-sm text-destructive" role="alert">
        {loadError}
      </p>
    );
  }

  const shared = { p: profile, onChange, errors };

  return (
    <>
      <PageHeader
        eyebrow="You"
        title="Profile"
        description="Fill this in once. Project X uses it to complete applications for you."
        actions={
          <Button variant="outline" size="sm" onClick={() => navigate({ section: "cvs" })}>
            <FileText /> Your CVs
          </Button>
        }
      />

      <div className="surface mb-4 flex flex-wrap items-center gap-5 p-5">
        <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-primary text-xl font-semibold text-primary-foreground shadow-[0_8px_24px_-8px_var(--glow)]">
          {initials(profile) || "·"}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold">{name}</p>
          <p className="truncate text-sm text-muted-foreground">
            {profile.headline || profile.email || "Add your details below"}
          </p>
          <div className="mt-1.5">
            <SaveBadge status={status} error={error} />
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden max-w-[14rem] text-right text-xs text-muted-foreground sm:block">
            {missing.length
              ? `Still to add: ${missing
                  .slice(0, 3)
                  .map((m) => m.label)
                  .join(", ")}${missing.length > 3 ? "…" : ""}`
              : "Everything common is filled in"}
          </div>
          <Ring value={completeness} />
        </div>
      </div>

      <div
        data-tour="profile-sections"
        className="sticky top-3 z-20 mb-4 flex justify-center"
      >
        <Segmented
          size="sm"
          ariaLabel="Profile sections"
          className={cn("glass shadow-lg")}
          value={active}
          onChange={(id) => {
            setActive(id);
            navigate({ section: "profile", part: id });
            document
              .getElementById(`profile-${id}`)
              ?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          items={PROFILE_SECTIONS.map((id) => ({ id, label: SECTION_LABELS[id] }))}
        />
      </div>

      {!loaded ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="space-y-4">
          <BasicsSection {...shared} />
          <ContactSection {...shared} />
          <LinksSection {...shared} />
          <AuthorizationSection {...shared} />
          <BackgroundSection {...shared} />
          <SelfIdSection {...shared} />
          <AnswersSection {...shared} />
          <MemorySection />
        </div>
      )}
    </>
  );
}
