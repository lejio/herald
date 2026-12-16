import type { UserProfile } from "@/api";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { navigate, type AppRoute } from "@/lib/routing";
import { CvsPage } from "./CvsPage";
import { PreferencesPage } from "./PreferencesPage";
import { ProfilePage } from "./ProfilePage";

type Tab = "details" | "master" | "preferences";

/** One home for the information used to find jobs and complete applications. */
export function ProfileWorkspace({ route, onSaved }: {
  route: AppRoute;
  onSaved: (profile: UserProfile) => void;
}) {
  const tab: Tab = route.section === "preferences" ? "preferences" : route.section === "cvs" ? "master" : "details";
  return (
    <div>
      <div className="mb-6 space-y-3">
        <p className="text-2xl font-semibold tracking-tight">Profile</p>
        <p className="text-sm text-muted-foreground">Your details, career record and job preferences, all in one place.</p>
        <Segmented<Tab>
          ariaLabel="Profile workspace"
          value={tab}
          onChange={(next) => navigate(next === "master" ? { section: "cvs", part: "master" } : next === "preferences" ? { section: "preferences" } : { section: "profile" })}
          items={[
            { id: "details", label: "Details" },
            { id: "master", label: "Master CV" },
            { id: "preferences", label: "Job preferences" },
          ]}
        />
      </div>
      {tab === "details" && <ProfilePage part={route.section === "profile" ? route.part : undefined} onSaved={onSaved} />}
      {tab === "master" && <>
        <Button variant="outline" size="sm" className="mb-4" onClick={() => navigate({ section: "cvs" })}>Open CV library and Studio</Button>
        <CvsPage part="master" embedded />
      </>}
      {tab === "preferences" && <PreferencesPage />}
    </div>
  );
}
