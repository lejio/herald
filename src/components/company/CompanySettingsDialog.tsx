import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { api, type CompanyDetail, type TrackingDefaults } from "@/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  formatTracking,
  normalizeUrl,
  parseTrackingFields,
  toFieldValues,
} from "@/lib/company";
import { TrackingFields } from "./TrackingFields";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `null` creates a new company. */
  company: CompanyDetail | null;
  /** The global tracking preference, shown as the "default" option. */
  defaults: TrackingDefaults;
  onSaved: (company: CompanyDetail) => void;
};

export function CompanySettingsDialog(props: Props) {
  const { open, onOpenChange } = props;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="gap-0 p-0 sm:max-w-xl">
        <SettingsForm {...props} />
      </DialogContent>
    </Dialog>
  );
}

function SettingsForm({ company, defaults, onSaved, onOpenChange }: Props) {
  const creating = company === null;
  const [name, setName] = useState(company?.name ?? "");
  const [website, setWebsite] = useState(company?.website ?? "");
  const [careersUrl, setCareersUrl] = useState(company?.careersUrl ?? "");
  const [tracked, setTracked] = useState(company?.tracked ?? true);
  const [notes, setNotes] = useState(company?.notes ?? "");
  const [useDefaults, setUseDefaults] = useState(company?.useDefaults ?? true);
  const [limits, setLimits] = useState(
    toFieldValues(company && !company.useDefaults ? company.customLimits : defaults),
  );
  const [confirmBlacklist, setConfirmBlacklist] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    if (creating && !name.trim()) return setError("Enter a company name.");
    const site = normalizeUrl(website);
    if (site === null) return setError("Website must be a valid http(s) address.");
    const careers = normalizeUrl(careersUrl);
    if (careers === null) return setError("Careers link must be a valid http(s) address.");

    const body: Record<string, unknown> = {
      name: creating ? name.trim() : company.name,
      website: site,
      careersUrl: careers,
      notes,
      tracked,
      useDefaults,
    };
    if (!creating) body.slug = company.slug;
    if (!useDefaults) {
      const parsed = parseTrackingFields(limits);
      if (!parsed.ok) return setError(parsed.error);
      Object.assign(body, parsed.value);
    }

    setBusy(true);
    try {
      const res = await api.upsertCompany(body);
      onSaved(res.company);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleBlacklist() {
    if (!company) return;
    if (!company.blacklisted && !confirmBlacklist) {
      setConfirmBlacklist(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await api.blacklistCompany(company.slug, !company.blacklisted);
      onSaved(res.company);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <DialogHeader className="px-5 pt-5 pb-4">
        <DialogTitle className="text-base">
          {creating ? "Track a company" : "Company settings"}
        </DialogTitle>
        <DialogDescription>
          {creating
            ? "Add an employer to follow its roles and applications."
            : `Settings for ${company.name} only. Other companies are unaffected.`}
        </DialogDescription>
      </DialogHeader>

      <div className="max-h-[62vh] space-y-6 overflow-y-auto border-t border-border px-5 py-5">
        <Section title="Company">
          {creating ? (
            <Field id="company-name" label="Name">
              <Input
                id="company-name"
                value={name}
                autoFocus
                placeholder="e.g. Anthropic"
                onChange={(e) => setName(e.target.value)}
              />
            </Field>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="company-website" label="Website">
              <Input
                id="company-website"
                value={website}
                placeholder="example.com"
                onChange={(e) => setWebsite(e.target.value)}
              />
            </Field>
            <Field id="company-careers" label="Careers link">
              <Input
                id="company-careers"
                value={careersUrl}
                placeholder="example.com/careers"
                onChange={(e) => setCareersUrl(e.target.value)}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5">
            <div className="min-w-0">
              <Label htmlFor="company-tracked">Follow this company</Label>
              <p className="mt-1 text-xs text-muted-foreground">
                Keep it in your Following list.
              </p>
            </div>
            <Switch id="company-tracked" checked={tracked} onCheckedChange={setTracked} />
          </div>
        </Section>

        <Section
          title="Application limits"
          description="Cap how many times you apply to this company."
        >
          <div role="radiogroup" aria-label="Application limits" className="grid gap-2">
            <ModeOption
              selected={useDefaults}
              onSelect={() => setUseDefaults(true)}
              title="Use my default"
              description={formatTracking(defaults)}
            />
            <ModeOption
              selected={!useDefaults}
              onSelect={() => setUseDefaults(false)}
              title="Custom for this company"
              description="Set limits just for this employer."
            />
          </div>
          {!useDefaults ? (
            <TrackingFields idPrefix="company" values={limits} onChange={setLimits} />
          ) : null}
        </Section>

        <Section title="Notes">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Referrals, contacts, interview notes…"
            aria-label="Notes"
            className="min-h-20"
          />
        </Section>

        {!creating ? (
          <Section title="Blacklist">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2.5">
              <p className="min-w-0 flex-1 basis-56 text-xs text-muted-foreground">
                {company.blacklisted
                  ? "This company is blacklisted and won't be tracked."
                  : confirmBlacklist
                    ? "This stops following the company and blocks new applications. Continue?"
                    : "Stop following this company and block new applications."}
              </p>
              <div className="flex items-center gap-2">
                {confirmBlacklist ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => setConfirmBlacklist(false)}
                  >
                    Keep
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant={company.blacklisted ? "outline" : "destructive"}
                  size="sm"
                  disabled={busy}
                  onClick={toggleBlacklist}
                >
                  {company.blacklisted
                    ? "Remove from blacklist"
                    : confirmBlacklist
                      ? "Yes, blacklist"
                      : "Blacklist"}
                </Button>
              </div>
            </div>
          </Section>
        ) : null}

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
      </div>

      <DialogFooter className="mx-0 mb-0">
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => onOpenChange(false)}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : creating ? "Track company" : "Save changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-3">
      <div>
        <h3 className="text-sm font-medium">{title}</h3>
        {description ? (
          <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Field({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function ModeOption({
  selected,
  onSelect,
  title,
  description,
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        selected
          ? "border-foreground/30 bg-muted/60"
          : "border-border hover:bg-muted/40",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
          selected ? "border-foreground" : "border-input",
        )}
      >
        {selected ? <span className="size-2 rounded-full bg-foreground" /> : null}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}
