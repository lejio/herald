import { useState } from "react";
import {
  BadgeCheck,
  Briefcase,
  ChevronDown,
  FileText,
  Globe,
  Lock,
  MapPin,
  MessageSquareQuote,
  Plus,
  Trash2,
  User,
} from "lucide-react";
import type { ProfileAddress, UserProfile } from "@/api";
import {
  ChoiceField,
  FormGrid,
  Section,
  SelectField,
  TextField,
} from "@/components/form-kit";
import { CvLibrary } from "@/components/profile/CvLibrary";
import { TagInput } from "@/components/TagInput";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  ANSWER_STARTERS,
  CURRENCIES,
  DISABILITY,
  EMPLOYMENT_TYPES,
  GENDERS,
  PRONOUNS,
  RACES,
  VETERAN,
  WORK_MODES,
  WORK_STATUS,
  YES_NO,
  YES_NO_DECLINE,
} from "@/lib/profile-options";
import { cn } from "@/lib/utils";

type SectionKey = "address" | "authorization" | "background" | "selfId";

export type SectionProps = {
  p: UserProfile;
  onChange: (next: UserProfile) => void;
  errors?: Record<string, string>;
};

function useSetters({ p, onChange }: SectionProps) {
  const set = <K extends keyof UserProfile>(key: K, value: UserProfile[K]) =>
    onChange({ ...p, [key]: value });
  const sub =
    <S extends SectionKey>(section: S) =>
    (key: keyof UserProfile[S], value: unknown) =>
      onChange({ ...p, [section]: { ...p[section], [key]: value } });
  return { set, sub };
}

export function BasicsSection(props: SectionProps) {
  const { p } = props;
  const { set } = useSetters(props);
  return (
    <Section
      id="profile-basics"
      title="Basics"
      description="How you appear on applications."
      icon={<User className="size-[18px]" />}
    >
      <FormGrid cols={3}>
        <TextField label="First name" value={p.firstName} onChange={(v) => set("firstName", v)} autoComplete="given-name" placeholder="Ada" />
        <TextField label="Middle name" value={p.middleName} onChange={(v) => set("middleName", v)} autoComplete="additional-name" placeholder="Optional" />
        <TextField label="Last name" value={p.lastName} onChange={(v) => set("lastName", v)} autoComplete="family-name" placeholder="Lovelace" />
      </FormGrid>
      <FormGrid className="mt-4">
        <TextField label="Preferred name" value={p.preferredName} onChange={(v) => set("preferredName", v)} hint="If different from your legal first name." />
        <SelectField label="Pronouns" value={p.pronouns} onChange={(v) => set("pronouns", v)} options={PRONOUNS} placeholder="Prefer not to say" />
        <TextField label="Headline" value={p.headline} onChange={(v) => set("headline", v)} placeholder="Software engineer" />
        <TextField
          label="Profile name"
          value={p.profileName}
          onChange={(v) => set("profileName", v.replace(/\s+/g, ""))}
          placeholder="adalovelace"
          hint="A short handle for this profile. No spaces."
          error={props.errors?.profileName}
          autoComplete="username"
        />
        <TextField className="sm:col-span-2" label="Short bio" multiline rows={3} value={p.bio} onChange={(v) => set("bio", v)} placeholder="A sentence or two about what you're looking for." />
      </FormGrid>
    </Section>
  );
}

export function ContactSection(props: SectionProps) {
  const { p } = props;
  const { set, sub } = useSetters(props);
  const setAddr = sub("address") as (k: keyof ProfileAddress, v: string) => void;
  return (
    <Section
      id="profile-contact"
      title="Contact and location"
      description="Used for contact fields and address questions."
      icon={<MapPin className="size-[18px]" />}
    >
      <FormGrid>
        <TextField label="Email" type="email" value={p.email} onChange={(v) => set("email", v)} placeholder="ada@example.com" autoComplete="email" error={props.errors?.email} />
        <TextField label="Phone" type="tel" value={p.phone} onChange={(v) => set("phone", v)} placeholder="+1 555 0100" autoComplete="tel" />
        <TextField className="sm:col-span-2" label="Address line 1" value={p.address.line1} onChange={(v) => setAddr("line1", v)} autoComplete="address-line1" />
        <TextField className="sm:col-span-2" label="Address line 2" value={p.address.line2} onChange={(v) => setAddr("line2", v)} autoComplete="address-line2" />
        <TextField label="City" value={p.address.city} onChange={(v) => setAddr("city", v)} autoComplete="address-level2" />
        <TextField label="State / region" value={p.address.region} onChange={(v) => setAddr("region", v)} autoComplete="address-level1" />
        <TextField label="Postal code" value={p.address.postalCode} onChange={(v) => setAddr("postalCode", v)} autoComplete="postal-code" />
        <TextField label="Country" value={p.address.country} onChange={(v) => setAddr("country", v)} autoComplete="country-name" />
        <TextField
          label="Location (as shown on forms)"
          value={p.location}
          onChange={(v) => set("location", v)}
          placeholder={[p.address.city, p.address.region].filter(Boolean).join(", ") || "San Francisco, CA"}
          hint="Used for fields like Where are you based?"
        />
        <TextField label="Time zone" value={p.timezone} onChange={(v) => set("timezone", v)} placeholder="America/New_York" />
        <ChoiceField label="Open to relocating?" value={p.willingToRelocate} onChange={(v) => set("willingToRelocate", v)} options={YES_NO} />
      </FormGrid>
    </Section>
  );
}

export function LinksSection(props: SectionProps) {
  const { p } = props;
  const { set } = useSetters(props);
  const setLink = (i: number, patch: Partial<{ label: string; url: string }>) =>
    set(
      "links",
      p.links.map((l, idx) => (idx === i ? { ...l, ...patch } : l)),
    );
  return (
    <Section
      id="profile-links"
      title="Links"
      description="Profiles and portfolios recruiters ask for."
      icon={<Globe className="size-[18px]" />}
    >
      <FormGrid>
        <TextField label="LinkedIn" type="url" value={p.linkedin} onChange={(v) => set("linkedin", v)} placeholder="https://linkedin.com/in/…" error={props.errors?.linkedin} />
        <TextField label="GitHub" type="url" value={p.github} onChange={(v) => set("github", v)} placeholder="https://github.com/…" error={props.errors?.github} />
        <TextField label="Portfolio" type="url" value={p.portfolio} onChange={(v) => set("portfolio", v)} placeholder="https://…" error={props.errors?.portfolio} />
        <TextField label="Personal website" type="url" value={p.website} onChange={(v) => set("website", v)} placeholder="https://example.com" error={props.errors?.website} />
      </FormGrid>
      <div className="mt-5 space-y-2">
        <p className="text-[13px] font-medium">Other links</p>
        {p.links.map((l, i) => (
          <div key={i} className="flex gap-2">
            <TextField className="w-40 shrink-0" label="Label" value={l.label} onChange={(v) => setLink(i, { label: v })} placeholder="Blog" />
            <TextField className="min-w-0 flex-1" label="URL" type="url" value={l.url} onChange={(v) => setLink(i, { url: v })} placeholder="https://…" />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="mt-[1.65rem] shrink-0 text-muted-foreground hover:text-destructive"
              aria-label="Remove link"
              onClick={() => set("links", p.links.filter((_, idx) => idx !== i))}
            >
              <Trash2 />
            </Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => set("links", [...p.links, { label: "", url: "" }])}>
          <Plus /> Add link
        </Button>
      </div>
    </Section>
  );
}

const F1_STATUSES = new Set(["f1-cpt", "f1-opt", "f1-stem-opt"]);

export function AuthorizationSection(props: SectionProps) {
  const { p } = props;
  const { sub } = useSetters(props);
  const set = sub("authorization") as (k: keyof UserProfile["authorization"], v: string) => void;
  const a = p.authorization;
  return (
    <Section
      id="profile-authorization"
      tour="profile-authorization"
      title="Work authorization"
      description="Almost every application asks about sponsorship. Answer once, honestly, and it's filled for you."
      icon={<BadgeCheck className="size-[18px]" />}
    >
      <FormGrid>
        <ChoiceField label="Legally authorized to work in the country you're applying in?" value={a.authorizedToWork} onChange={(v) => set("authorizedToWork", v)} options={YES_NO} />
        <ChoiceField label="Will you now require visa sponsorship?" value={a.requiresSponsorship} onChange={(v) => set("requiresSponsorship", v)} options={YES_NO} />
        <ChoiceField label="Will you require sponsorship in the future?" value={a.futureSponsorship} onChange={(v) => set("futureSponsorship", v)} options={YES_NO} hint="For example, moving from F-1 OPT to H-1B." />
        <TextField label="Country you work in" value={a.workCountry} onChange={(v) => set("workCountry", v)} placeholder="United States" />
        <SelectField label="Current status" value={a.status} onChange={(v) => set("status", v)} options={WORK_STATUS} />
        {a.status === "other" ? (
          <TextField label="Describe your status" value={a.statusOther} onChange={(v) => set("statusOther", v)} />
        ) : (
          <TextField label="Authorization valid until" type="date" value={a.expiry} onChange={(v) => set("expiry", v)} hint="Optional" error={props.errors?.expiry} />
        )}
        <TextField label="Earliest start date" type="date" value={a.startDate} onChange={(v) => set("startDate", v)} error={props.errors?.startDate} />
        <TextField label="Notice period" value={a.noticePeriod} onChange={(v) => set("noticePeriod", v)} placeholder="Immediately, 2 weeks…" />
      </FormGrid>
      {F1_STATUSES.has(a.status) ? (
        <p className="mt-4 rounded-xl bg-accent/60 px-4 py-3 text-sm text-accent-foreground">
          On an F-1? Most employers want <strong>authorized: Yes</strong> (via OPT/CPT) and{" "}
          <strong>sponsorship now: No</strong>, but <strong>sponsorship in the future: Yes</strong> if
          you'll need an H-1B later. Answer how it applies to you.
        </p>
      ) : null}
    </Section>
  );
}

export function BackgroundSection(props: SectionProps) {
  const { p } = props;
  const { sub } = useSetters(props);
  const set = sub("background") as (k: keyof UserProfile["background"], v: unknown) => void;
  const b = p.background;
  const setEdu = (i: number, key: string, v: string) =>
    set("education", b.education.map((e, idx) => (idx === i ? { ...e, [key]: v } : e)));
  return (
    <Section
      id="profile-background"
      title="Background"
      description="Experience, education and what you're looking for."
      icon={<Briefcase className="size-[18px]" />}
    >
      <FormGrid>
        <TextField label="Current title" value={b.currentTitle} onChange={(v) => set("currentTitle", v)} />
        <TextField label="Current company" value={b.currentCompany} onChange={(v) => set("currentCompany", v)} />
        <TextField label="Years of experience" inputMode="numeric" value={b.yearsExperience} onChange={(v) => set("yearsExperience", v)} />
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <TextField label="Desired salary" inputMode="numeric" value={b.desiredSalary} onChange={(v) => set("desiredSalary", v)} placeholder="120000" />
          <SelectField label="Currency" value={b.salaryCurrency || "USD"} onChange={(v) => set("salaryCurrency", v)} options={CURRENCIES.map((c) => ({ value: c, label: c }))} placeholder="USD" />
        </div>
        <ChoiceField label="Preferred work mode" value={b.workMode} onChange={(v) => set("workMode", v)} options={WORK_MODES} />
        <ChoiceField label="Employment type" value={b.employmentType} onChange={(v) => set("employmentType", v)} options={EMPLOYMENT_TYPES} />
      </FormGrid>

      <div className="mt-5 space-y-2">
        <p className="text-[13px] font-medium">Skills</p>
        <TagInput values={b.skills} onChange={(v) => set("skills", v)} placeholder="TypeScript, Python, SQL…" />
      </div>

      <div className="mt-5 space-y-3">
        <p className="text-[13px] font-medium">Education</p>
        {b.education.map((e, i) => (
          <div key={i} className="rounded-2xl border border-border bg-muted/30 p-4">
            <FormGrid cols={3}>
              <TextField className="sm:col-span-2" label="School" value={e.school} onChange={(v) => setEdu(i, "school", v)} />
              <TextField label="Degree" value={e.degree} onChange={(v) => setEdu(i, "degree", v)} placeholder="B.S." />
              <TextField label="Field of study" value={e.field} onChange={(v) => setEdu(i, "field", v)} />
              <TextField label="Graduation" value={e.graduation} onChange={(v) => setEdu(i, "graduation", v)} placeholder="2026-05" />
              <TextField label="GPA" value={e.gpa} onChange={(v) => setEdu(i, "gpa", v)} />
            </FormGrid>
            <Button type="button" variant="ghost" size="sm" className="mt-2 text-muted-foreground hover:text-destructive" onClick={() => set("education", b.education.filter((_, idx) => idx !== i))}>
              <Trash2 /> Remove
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            set("education", [...b.education, { school: "", degree: "", field: "", graduation: "", gpa: "" }])
          }
        >
          <Plus /> Add education
        </Button>
      </div>
    </Section>
  );
}

export function SelfIdSection(props: SectionProps) {
  const { p } = props;
  const { sub } = useSetters(props);
  const set = sub("selfId") as (k: keyof UserProfile["selfId"], v: string) => void;
  const s = p.selfId;
  const [open, setOpen] = useState(() => Object.values(s).some(Boolean));
  return (
    <Section
      id="profile-selfid"
      title="Voluntary self-identification"
      description="Entirely optional. Many US employers ask these for equal-opportunity reporting. They're never required, and leaving them blank is fine."
      icon={<Lock className="size-[18px]" />}
      actions={
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? "Hide" : "Show"}
          <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
        </Button>
      }
    >
      <p className="text-sm text-muted-foreground">
        Stored only on this device. Used only to fill these questions when you choose Autofill, and
        never sent anywhere else.
      </p>
      {open ? (
        <FormGrid className="mt-4">
          <SelectField label="Gender" value={s.gender} onChange={(v) => set("gender", v)} options={GENDERS} />
          <SelectField label="Race / ethnicity" value={s.race} onChange={(v) => set("race", v)} options={RACES} />
          <SelectField label="Hispanic or Latino" value={s.hispanic} onChange={(v) => set("hispanic", v)} options={YES_NO_DECLINE} />
          <SelectField label="Veteran status" value={s.veteran} onChange={(v) => set("veteran", v)} options={VETERAN} />
          <SelectField label="Disability status" value={s.disability} onChange={(v) => set("disability", v)} options={DISABILITY} />
          <SelectField label="LGBTQ+" value={s.lgbtq} onChange={(v) => set("lgbtq", v)} options={YES_NO_DECLINE} />
          <TextField label="Country of origin" value={s.countryOfOrigin} onChange={(v) => set("countryOfOrigin", v)} />
          <TextField label="Citizenship" value={s.citizenship} onChange={(v) => set("citizenship", v)} />
        </FormGrid>
      ) : null}
    </Section>
  );
}

export function AnswersSection(props: SectionProps) {
  const { p } = props;
  const { set } = useSetters(props);
  const nextId = () => `a${Date.now().toString(36)}`;
  const setAns = (i: number, patch: Partial<{ question: string; answer: string }>) =>
    set("answers", p.answers.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));
  const unused = ANSWER_STARTERS.filter((q) => !p.answers.some((a) => a.question === q));
  return (
    <Section
      id="profile-answers"
      title="Answer bank"
      description="Reusable answers to questions that keep coming up. Apply mode can paste them in."
      icon={<MessageSquareQuote className="size-[18px]" />}
    >
      <div className="space-y-3">
        {p.answers.map((a, i) => (
          <div key={a.id} className="space-y-2 rounded-2xl border border-border bg-muted/30 p-4">
            <TextField label="Question" value={a.question} onChange={(v) => setAns(i, { question: v })} />
            <Textarea rows={3} value={a.answer} onChange={(e) => setAns(i, { answer: e.target.value })} placeholder="Your answer" aria-label="Answer" />
            <Button type="button" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive" onClick={() => set("answers", p.answers.filter((_, idx) => idx !== i))}>
              <Trash2 /> Remove
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => set("answers", [...p.answers, { id: nextId(), question: "", answer: "" }])}>
            <Plus /> Add answer
          </Button>
          {unused.slice(0, 3).map((q) => (
            <Button key={q} type="button" variant="ghost" size="sm" className="text-muted-foreground" onClick={() => set("answers", [...p.answers, { id: nextId(), question: q, answer: "" }])}>
              <Plus /> {q}
            </Button>
          ))}
        </div>
      </div>
    </Section>
  );
}

export function CvSection() {
  return (
    <Section
      id="profile-cvs"
      tour="profile-cvs"
      title="CVs"
      description="Keep as many versions as you like. Anything you upload or create in the app shows up here."
      icon={<FileText className="size-[18px]" />}
    >
      <CvLibrary />
    </Section>
  );
}
