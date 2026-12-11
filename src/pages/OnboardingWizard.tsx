import { useEffect, useState } from "react";
import {
  api,
  emptyProfile,
  type PortalsResponse,
  type UserProfile,
} from "@/api";
import { ProfileForm } from "@/components/ProfileForm";
import { WizardChrome } from "@/components/onboarding/WizardChrome";
import { TagInput } from "@/components/TagInput";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Props = {
  initialProfile?: UserProfile;
  onComplete: (profile: UserProfile) => void;
};

export function OnboardingWizard({ initialProfile, onComplete }: Props) {
  const [step, setStep] = useState(1);
  const [profile, setProfile] = useState<UserProfile>(
    initialProfile || emptyProfile(),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [importSummary, setImportSummary] = useState<string | null>(null);
  const [draft, setDraft] = useState({
    positive: [] as string[],
    allow: [] as string[],
    salaryMin: "",
    maxAge: "",
  });

  useEffect(() => {
    if (initialProfile) setProfile(initialProfile);
  }, [initialProfile]);

  useEffect(() => {
    api
      .portals()
      .then((data: PortalsResponse) => {
        setDraft({
          positive: [...(data.title_filter?.positive || [])],
          allow: [...(data.location_filter?.allow || [])],
          salaryMin:
            data.salary_filter?.min != null
              ? String(data.salary_filter.min)
              : "",
          maxAge:
            data.max_posting_age_days != null
              ? String(data.max_posting_age_days)
              : "",
        });
      })
      .catch(() => {
        /* filters optional during setup */
      });
  }, []);

  async function saveProfileAndContinue() {
    setBusy(true);
    setError(null);
    try {
      const state = await api.updateProfile(profile);
      setProfile(state.profile);
      setStep(3);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveFiltersAndContinue(skip: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (!skip) {
        await api.updateFilters({
          title_filter: { positive: draft.positive },
          location_filter: { allow: draft.allow },
          salary_filter: {
            min: draft.salaryMin ? Number(draft.salaryMin) : 0,
            currency: "USD",
          },
          max_posting_age_days: draft.maxAge ? Number(draft.maxAge) : null,
        });
      }
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function importPortalsAndContinue(skip: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (!skip) {
        const data = await api.importPortals();
        const companies = data.counts?.tracked_companies?.total ?? 0;
        const boards = data.counts?.job_boards?.total ?? 0;
        setImportSummary(
          `Imported ${companies} companies and ${boards} job boards.`,
        );
      } else {
        setImportSummary(null);
      }
      setStep(5);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      const state = await api.completeOnboarding();
      onComplete(state.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  if (step === 1) {
    return (
      <WizardChrome
        step={1}
        title="Welcome to Project X"
        description="A local workspace for tracking company portals, scanning jobs, and triaging matches. Everything stays on this machine."
        onNext={() => {
          setError(null);
          setStep(2);
        }}
        nextLabel="Get started"
      >
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li>No account or cloud sync — your data never leaves this device.</li>
          <li>A short setup so scans match what you actually want.</li>
          <li>You can change profile, filters, and portals anytime.</li>
        </ul>
      </WizardChrome>
    );
  }

  if (step === 2) {
    return (
      <WizardChrome
        step={2}
        title="Your profile"
        description="Profile name identifies this Profile (no spaces). First, middle, last name and the rest are kept for job applications."
        error={error}
        busy={busy}
        onBack={() => {
          setError(null);
          setStep(1);
        }}
        onNext={saveProfileAndContinue}
        nextLabel="Continue"
      >
        <ProfileForm
          idPrefix="onboard"
          value={profile}
          onChange={setProfile}
          disabled={busy}
        />
      </WizardChrome>
    );
  }

  if (step === 3) {
    return (
      <WizardChrome
        step={3}
        title="Scan filters"
        description="Optional starting rules. You can refine these later under Filters."
        error={error}
        busy={busy}
        onBack={() => {
          setError(null);
          setStep(2);
        }}
        onNext={() => saveFiltersAndContinue(false)}
        nextLabel="Save & continue"
        extraActions={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => saveFiltersAndContinue(true)}
          >
            Skip
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor="onboard-titles">Job titles to match</Label>
            <TagInput
              id="onboard-titles"
              values={draft.positive}
              onChange={(positive) => setDraft((d) => ({ ...d, positive }))}
              placeholder="e.g. Software Engineer"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="onboard-locs">Locations to allow</Label>
            <TagInput
              id="onboard-locs"
              values={draft.allow}
              onChange={(allow) => setDraft((d) => ({ ...d, allow }))}
              placeholder="e.g. Remote, New York"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="onboard-sal">Salary min (USD)</Label>
              <Input
                id="onboard-sal"
                type="number"
                min={0}
                value={draft.salaryMin}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, salaryMin: e.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="onboard-age">Max posting age (days)</Label>
              <Input
                id="onboard-age"
                type="number"
                min={0}
                value={draft.maxAge}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, maxAge: e.target.value }))
                }
              />
            </div>
          </div>
        </div>
      </WizardChrome>
    );
  }

  if (step === 4) {
    return (
      <WizardChrome
        step={4}
        title="Import starter portals"
        description="Load the bundled company and job-board list so you can start scanning quickly. You can skip and add portals yourself."
        error={error}
        busy={busy}
        onBack={() => {
          setError(null);
          setStep(3);
        }}
        onNext={() => importPortalsAndContinue(false)}
        nextLabel="Import stock list"
        extraActions={
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => importPortalsAndContinue(true)}
          >
            Skip
          </Button>
        }
      >
        <p className="text-sm text-muted-foreground">
          The stock seed includes roughly 205 tracked companies and 32 job
          boards from the Career Ops template. Existing portals will be backed
          up before import.
        </p>
      </WizardChrome>
    );
  }

  return (
    <WizardChrome
      step={5}
      title="You’re ready"
      description="Head into the app to manage portals, run a scan, and triage matches in Inbox."
      error={error}
      busy={busy}
      onBack={() => {
        setError(null);
        setStep(4);
      }}
      onNext={finish}
      nextLabel="Enter Project X"
    >
      <ul className="space-y-2 text-sm text-muted-foreground">
        <li>
          Profile saved
          {profile.profileName
            ? ` as ${profile.profileName}`
            : profile.firstName
              ? ` for ${profile.firstName}`
              : ""}.
        </li>
        {importSummary ? <li>{importSummary}</li> : <li>Portals import skipped.</li>}
        <li>Open Profile or Settings anytime from the sidebar account menu.</li>
      </ul>
    </WizardChrome>
  );
}
