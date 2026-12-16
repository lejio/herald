import { SaveBadge } from "@/components/SaveBadge";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { BrainCircuit, Briefcase, Mail, MessageSquareQuote, User } from "lucide-react";
import { api, type UserProfile } from "@/api";
import { ErrorBanner } from "@/components/ErrorBanner";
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
import { Segmented } from "@/components/ui/segmented";
import { useAutosave } from "@/hooks/useAutosave";
import { useDataChanged } from "@/lib/data-events";
import { navigate, type ProfileSection } from "@/lib/routing";

const TABS = [
  { id: "basics", label: "Personal", icon: User },
  { id: "contact", label: "Contact & links", icon: Mail },
  { id: "authorization", label: "Applications", icon: Briefcase },
  { id: "answers", label: "Answers", icon: MessageSquareQuote },
  { id: "memory", label: "Memory", icon: BrainCircuit },
] as const;

type ProfileTab = (typeof TABS)[number]["id"];

const TAB_BY_SECTION: Record<ProfileSection, ProfileTab> = {
  basics: "basics",
  contact: "contact",
  links: "contact",
  authorization: "authorization",
  background: "authorization",
  selfid: "authorization",
  answers: "answers",
  memory: "memory",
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

type Props = {
  part?: ProfileSection;
  onSaved?: (profile: UserProfile) => void;
};

export function ProfilePage({ part, onSaved }: Props) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const active = TAB_BY_SECTION[part ?? "basics"];
  const panelId = useId();
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const { status, error, schedule, cancel } = useAutosave<UserProfile>(async (value) => {
    const state = await api.updateProfile(value);
    onSavedRef.current?.(state.profile);
  });

  useEffect(() => {
    let live = true;
    api
      .profile()
      .then(({ profile }) => {
        if (live) setProfile(profile);
      })
      .catch((e) => {
        if (live) setLoadError(e instanceof Error ? e.message : String(e));
      });
    return () => { live = false; };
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

  // Bookmarks and assistant actions can still target a specific subsection.
  const ready = profile !== null;
  useEffect(() => {
    if (!ready) return;
    if (part && part !== active) {
      document.getElementById(`profile-${part}`)?.scrollIntoView?.({ block: "start" });
    } else {
      window.scrollTo({ top: 0 });
    }
  }, [part, active, ready]);

  const field = status === "error" && error ? errorField(error) : null;
  const editorProps = profile && {
    p: profile,
    onChange,
    errors: field && error ? { [field]: error } : undefined,
  };

  return (
    <>
      <PageHeader
        title="Profile"
        description="Manage the details Herald uses on applications and CVs."
        actions={ready && <SaveBadge status={status} error={error} />}
      />

      <div className="mb-6" data-tour="profile-sections">
        <Segmented
          ariaLabel="Profile sections"
          panelId={panelId}
          className="flex flex-wrap rounded-2xl sm:inline-flex sm:rounded-full"
          value={active}
          onChange={(id) => navigate({ section: "profile", part: id === "basics" ? undefined : id })}
          items={TABS.map(({ id, label, icon: Icon }) => ({ id, label, icon: <Icon className="size-3.5" /> }))}
        />
      </div>

      <div id={panelId} role="tabpanel" aria-labelledby={`${panelId}-${active}`}>
        {loadError ? (
          <ErrorBanner message={loadError} />
        ) : editorProps ? (
          <div className="surface divide-y divide-border">
            {active === "basics" && <BasicsSection {...editorProps} />}
            {active === "contact" && (
              <>
                <ContactSection {...editorProps} />
                <LinksSection {...editorProps} />
              </>
            )}
            {active === "authorization" && (
              <>
                <AuthorizationSection {...editorProps} />
                <BackgroundSection {...editorProps} />
                <SelfIdSection {...editorProps} />
              </>
            )}
            {active === "answers" && <AnswersSection {...editorProps} />}
            {active === "memory" && <MemorySection />}
          </div>
        ) : (
          <p className="surface p-5 text-sm text-muted-foreground" role="status">Loading profile…</p>
        )}
      </div>
    </>
  );
}
