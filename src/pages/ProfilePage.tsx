import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api, emptyProfile, type UserProfile } from "@/api";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { ProfileForm } from "@/components/ProfileForm";
import { Button } from "@/components/ui/button";

type Props = {
  onSaved?: (profile: UserProfile) => void;
};

export function ProfilePage({ onSaved }: Props) {
  const [profile, setProfile] = useState<UserProfile>(emptyProfile());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api
      .profile()
      .then((state) => setProfile(state.profile))
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const state = await api.updateProfile(profile);
      setProfile(state.profile);
      setSaved(true);
      onSaved?.(state.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Profile"
        description="Profile name identifies this Profile (no spaces). First, middle, last name and the rest are kept for job applications."
      />
      <ErrorBanner message={error} />
      <form onSubmit={save} className="space-y-6">
        <ProfileForm value={profile} onChange={setProfile} disabled={busy} />
        <div className="flex items-center gap-3">
          <Button type="submit" size="sm" disabled={busy}>
            {busy ? "Saving…" : "Save profile"}
          </Button>
          {saved ? (
            <span className="text-sm text-muted-foreground">Saved</span>
          ) : null}
        </div>
      </form>
    </>
  );
}
