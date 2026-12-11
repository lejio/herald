import { useEffect, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Plus, Trash2 } from "lucide-react";
import type {
  MasterBullet,
  MasterCredit,
  MasterCv,
  MasterEducation,
  MasterExperience,
  MasterProject,
  MasterSkillGroup,
} from "@/api";
import { FormGrid, TextField } from "@/components/form-kit";
import { TagInput } from "@/components/TagInput";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export function uid(prefix: string) {
  return `${prefix}${Math.random().toString(36).slice(2, 10)}`;
}

const MASTER_SECTIONS = [
  { id: "headline", label: "Headline" },
  { id: "experience", label: "Experience" },
  { id: "projects", label: "Projects" },
  { id: "education", label: "Education" },
  { id: "skills", label: "Skills" },
  { id: "certifications", label: "Certifications" },
  { id: "awards", label: "Awards" },
] as const;

type MasterSectionId = (typeof MASTER_SECTIONS)[number]["id"];

function sectionDomId(id: MasterSectionId) {
  return `master-${id}`;
}

function move<T>(list: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= list.length) return list;
  const next = list.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

function replaceAt<T>(list: T[], i: number, value: T): T[] {
  return list.map((x, idx) => (idx === i ? value : x));
}

function useSectionSpy() {
  const [active, setActive] = useState<MasterSectionId>(MASTER_SECTIONS[0].id);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const els = MASTER_SECTIONS.map((s) => document.getElementById(sectionDomId(s.id))).filter(
      (e): e is HTMLElement => e != null,
    );
    if (els.length === 0) return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (visible) {
          const id = visible.target.id.replace(/^master-/, "") as MasterSectionId;
          if (MASTER_SECTIONS.some((s) => s.id === id)) setActive(id);
        }
      },
      { rootMargin: "-20% 0px -65% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const go = (id: MasterSectionId) => {
    setActive(id);
    const el = document.getElementById(sectionDomId(id));
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };

  return { active, go };
}

function SectionNav({
  active,
  onGo,
  variant,
}: {
  active: MasterSectionId;
  onGo: (id: MasterSectionId) => void;
  variant: "rail" | "strip";
}) {
  if (variant === "strip") {
    return (
      <nav
        aria-label="Master CV sections"
        className="sticky top-3 z-20 -mx-1 overflow-x-auto px-1"
        data-tour="master-section-nav-strip"
      >
        <ul className="flex w-max gap-1 rounded-full border border-border/60 bg-background/80 p-1 shadow-sm backdrop-blur-md">
          {MASTER_SECTIONS.map((s) => {
            const isActive = active === s.id;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => onGo(s.id)}
                  aria-current={isActive ? "true" : undefined}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                    isActive
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {s.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    );
  }

  return (
    <nav aria-label="Master CV sections" className="sticky top-3 self-start" data-tour="master-section-nav">
      <ul className="space-y-0.5 border-l border-border/70">
        {MASTER_SECTIONS.map((s) => {
          const isActive = active === s.id;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onGo(s.id)}
                aria-current={isActive ? "true" : undefined}
                className={cn(
                  "-ml-px block w-full border-l-2 py-1.5 pl-3 text-left text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                  isActive
                    ? "border-primary font-medium text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {s.label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Block({
  id,
  title,
  hint,
  count,
  onAdd,
  addLabel,
  children,
}: {
  id: MasterSectionId;
  title: string;
  hint?: string;
  count?: number;
  onAdd?: () => void;
  addLabel?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={sectionDomId(id)}
      className="scroll-mt-24 space-y-3 border-t border-border pt-6 first:border-t-0 first:pt-0"
      aria-label={title}
    >
      <header className="flex items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">
            {title}
            {count ? <span className="ml-2 font-normal text-muted-foreground tabular-nums">{count}</span> : null}
          </h3>
          {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {onAdd ? (
          <Button type="button" variant="outline" size="sm" onClick={onAdd}>
            <Plus /> {addLabel ?? "Add"}
          </Button>
        ) : null}
      </header>
      {children}
    </section>
  );
}

/** A collapsible row: one line when closed, the full form when open. */
function Entry({
  title,
  sub,
  open,
  onToggle,
  onUp,
  onDown,
  onRemove,
  children,
  label,
}: {
  title: string;
  sub?: string;
  open: boolean;
  onToggle: () => void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove: () => void;
  children: ReactNode;
  label: string;
}) {
  return (
    <div className={cn("border-b border-border/70 last:border-b-0", open && "bg-muted/30")}>
      <div className="flex items-center gap-1 py-1">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-label={`${open ? "Collapse" : "Expand"} ${label}`}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 py-1.5 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/60"
        >
          <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{title || <span className="text-muted-foreground">Untitled</span>}</span>
            {sub ? <span className="block truncate text-xs text-muted-foreground">{sub}</span> : null}
          </span>
        </button>
        {onUp ? (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} up`} onClick={onUp}>
            <ArrowUp />
          </Button>
        ) : null}
        {onDown ? (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Move ${label} down`} onClick={onDown}>
            <ArrowDown />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground hover:text-destructive"
          aria-label={`Remove ${label}`}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>
      {open ? <div className="space-y-4 px-1.5 pb-4 pt-1">{children}</div> : null}
    </div>
  );
}

function Bullets({
  bullets,
  onChange,
  placeholder,
  label,
}: {
  bullets: MasterBullet[];
  onChange: (next: MasterBullet[]) => void;
  placeholder?: string;
  label: string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-[13px] font-medium">
        Bullets <span className="font-normal text-muted-foreground">Strongest first. When a CV is short on space, later bullets go first.</span>
      </p>
      {bullets.map((b, i) => (
        <div key={b.id} className="flex items-start gap-1.5">
          <Textarea
            rows={2}
            aria-label={`${label} bullet ${i + 1}`}
            value={b.text}
            placeholder={placeholder}
            className="min-h-0 flex-1"
            onChange={(e) => onChange(replaceAt(bullets, i, { ...b, text: e.target.value }))}
          />
          <div className="flex flex-col">
            <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move bullet ${i + 1} up`} disabled={i === 0} onClick={() => onChange(move(bullets, i, -1))}>
              <ArrowUp />
            </Button>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={`Move bullet ${i + 1} down`} disabled={i === bullets.length - 1} onClick={() => onChange(move(bullets, i, 1))}>
              <ArrowDown />
            </Button>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-destructive"
            aria-label={`Remove bullet ${i + 1}`}
            onClick={() => onChange(bullets.filter((_, idx) => idx !== i))}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      <Button type="button" variant="ghost" size="sm" onClick={() => onChange([...bullets, { id: uid("b"), text: "" }])}>
        <Plus /> Add bullet
      </Button>
      <p className="text-[11px] text-muted-foreground">Wrap a phrase in **double asterisks** to make it bold.</p>
    </div>
  );
}

function useOpen(initial: string | null = null) {
  const [open, setOpen] = useState<string | null>(initial);
  return { open, toggle: (id: string) => setOpen((cur) => (cur === id ? null : id)), set: setOpen };
}

const dateSub = (start: string, end: string, current: boolean) =>
  [start, current ? "Present" : end].filter(Boolean).join(" to ");

export function MasterEditor({
  master,
  onChange,
  toolbar,
}: {
  master: MasterCv;
  onChange: (next: MasterCv) => void;
  toolbar?: ReactNode;
}) {
  const set = <K extends keyof MasterCv>(key: K, value: MasterCv[K]) => onChange({ ...master, [key]: value });
  const exp = useOpen();
  const proj = useOpen();
  const edu = useOpen();
  const { active, go } = useSectionSpy();

  const addExperience = () => {
    const entry: MasterExperience = { id: uid("x"), company: "", role: "", location: "", start: "", end: "", current: false, bullets: [{ id: uid("b"), text: "" }] };
    set("experience", [entry, ...master.experience]);
    exp.set(entry.id);
  };
  const addProject = () => {
    const entry: MasterProject = { id: uid("p"), name: "", url: "", tech: "", bullets: [{ id: uid("b"), text: "" }] };
    set("projects", [...master.projects, entry]);
    proj.set(entry.id);
  };
  const addEducation = () => {
    const entry: MasterEducation = { id: uid("d"), school: "", degree: "", field: "", location: "", graduation: "", gpa: "", details: "" };
    set("education", [...master.education, entry]);
    edu.set(entry.id);
  };

  const form = (
    <div className="space-y-6">
      {toolbar}

      <Block id="headline" title="Headline and summary" hint="Shown at the top of every CV unless a CV overrides it.">
        <TextField label="Headline" value={master.headline} onChange={(v) => set("headline", v)} placeholder="Backend engineer" hint="A few words under your name." />
        <TextField label="Summary" multiline rows={4} value={master.summary} onChange={(v) => set("summary", v)} placeholder="Two or three sentences on what you do and what you're after." />
      </Block>

      <Block id="experience" title="Experience" count={master.experience.length} onAdd={addExperience} addLabel="Add role" hint="Newest first. Contact details come from your Profile.">
        {master.experience.length === 0 ? <p className="text-sm text-muted-foreground">No roles yet.</p> : null}
        <div>
          {master.experience.map((e, i) => {
            const patch = (p: Partial<MasterExperience>) => set("experience", replaceAt(master.experience, i, { ...e, ...p }));
            return (
              <Entry
                key={e.id}
                label={e.company || e.role || `role ${i + 1}`}
                title={[e.role, e.company].filter(Boolean).join(" at ")}
                sub={[dateSub(e.start, e.end, e.current), `${e.bullets.length} bullet${e.bullets.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
                open={exp.open === e.id}
                onToggle={() => exp.toggle(e.id)}
                onUp={i > 0 ? () => set("experience", move(master.experience, i, -1)) : undefined}
                onDown={i < master.experience.length - 1 ? () => set("experience", move(master.experience, i, 1)) : undefined}
                onRemove={() => set("experience", master.experience.filter((_, idx) => idx !== i))}
              >
                <FormGrid>
                  <TextField label="Role" value={e.role} onChange={(v) => patch({ role: v })} placeholder="Software Engineer" />
                  <TextField label="Company" value={e.company} onChange={(v) => patch({ company: v })} />
                  <TextField label="Location" value={e.location} onChange={(v) => patch({ location: v })} placeholder="Remote" />
                  <div className="grid grid-cols-2 gap-2">
                    <TextField label="Start" value={e.start} onChange={(v) => patch({ start: v })} placeholder="2022-06" />
                    <TextField label="End" value={e.current ? "" : e.end} disabled={e.current} onChange={(v) => patch({ end: v })} placeholder={e.current ? "Present" : "2024-03"} />
                  </div>
                </FormGrid>
                <label className="flex w-fit items-center gap-2 text-sm">
                  <Checkbox checked={e.current} onCheckedChange={(c) => patch({ current: c === true })} aria-label="I currently work here" />
                  I currently work here
                </label>
                <Bullets label={e.company || e.role || "Role"} bullets={e.bullets} onChange={(bullets) => patch({ bullets })} placeholder="Led X, which led to Y (with a number if you have one)" />
              </Entry>
            );
          })}
        </div>
      </Block>

      <Block id="projects" title="Projects" count={master.projects.length} onAdd={addProject} addLabel="Add project">
        <div>
          {master.projects.map((p, i) => {
            const patch = (x: Partial<MasterProject>) => set("projects", replaceAt(master.projects, i, { ...p, ...x }));
            return (
              <Entry
                key={p.id}
                label={p.name || `project ${i + 1}`}
                title={p.name}
                sub={p.tech}
                open={proj.open === p.id}
                onToggle={() => proj.toggle(p.id)}
                onUp={i > 0 ? () => set("projects", move(master.projects, i, -1)) : undefined}
                onDown={i < master.projects.length - 1 ? () => set("projects", move(master.projects, i, 1)) : undefined}
                onRemove={() => set("projects", master.projects.filter((_, idx) => idx !== i))}
              >
                <FormGrid>
                  <TextField label="Name" value={p.name} onChange={(v) => patch({ name: v })} />
                  <TextField label="Link" type="url" value={p.url} onChange={(v) => patch({ url: v })} placeholder="https://…" />
                  <TextField className="sm:col-span-2" label="Tech" value={p.tech} onChange={(v) => patch({ tech: v })} placeholder="Go, Postgres, React" />
                </FormGrid>
                <Bullets label={p.name || "Project"} bullets={p.bullets} onChange={(bullets) => patch({ bullets })} />
              </Entry>
            );
          })}
        </div>
      </Block>

      <Block id="education" title="Education" count={master.education.length} onAdd={addEducation} addLabel="Add school">
        <div>
          {master.education.map((d, i) => {
            const patch = (x: Partial<MasterEducation>) => set("education", replaceAt(master.education, i, { ...d, ...x }));
            return (
              <Entry
                key={d.id}
                label={d.school || `school ${i + 1}`}
                title={d.school}
                sub={[d.degree, d.field, d.graduation].filter(Boolean).join(" · ")}
                open={edu.open === d.id}
                onToggle={() => edu.toggle(d.id)}
                onUp={i > 0 ? () => set("education", move(master.education, i, -1)) : undefined}
                onDown={i < master.education.length - 1 ? () => set("education", move(master.education, i, 1)) : undefined}
                onRemove={() => set("education", master.education.filter((_, idx) => idx !== i))}
              >
                <FormGrid cols={3}>
                  <TextField className="sm:col-span-2" label="School" value={d.school} onChange={(v) => patch({ school: v })} />
                  <TextField label="Degree" value={d.degree} onChange={(v) => patch({ degree: v })} placeholder="B.S." />
                  <TextField label="Field" value={d.field} onChange={(v) => patch({ field: v })} />
                  <TextField label="Graduation" value={d.graduation} onChange={(v) => patch({ graduation: v })} placeholder="2026-05" />
                  <TextField label="GPA" value={d.gpa} onChange={(v) => patch({ gpa: v })} />
                  <TextField className="sm:col-span-3" label="Details" value={d.details} onChange={(v) => patch({ details: v })} placeholder="Honors, relevant coursework" />
                </FormGrid>
              </Entry>
            );
          })}
        </div>
      </Block>

      <Block
        id="skills"
        title="Skills"
        count={master.skills.length}
        onAdd={() => set("skills", [...master.skills, { id: uid("s"), category: "", items: [] }])}
        addLabel="Add group"
        hint="Grouped lines such as Languages or Tools. Never trimmed to fit a page."
      >
        <div>
          {master.skills.map((s, i) => {
            const patch = (x: Partial<MasterSkillGroup>) => set("skills", replaceAt(master.skills, i, { ...s, ...x }));
            return (
              <div key={s.id} className="flex items-start gap-2 border-b border-border/70 py-3 last:border-b-0">
                <TextField className="w-40 shrink-0" label="Group" value={s.category} onChange={(v) => patch({ category: v })} placeholder="Languages" />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <span className="text-[13px] font-medium">Skills</span>
                  <TagInput values={s.items} onChange={(items) => patch({ items })} placeholder="Python, Go, SQL…" />
                </div>
                <Button type="button" variant="ghost" size="icon-sm" className="mt-6 text-muted-foreground hover:text-destructive" aria-label={`Remove ${s.category || "skill group"}`} onClick={() => set("skills", master.skills.filter((_, idx) => idx !== i))}>
                  <Trash2 />
                </Button>
              </div>
            );
          })}
        </div>
      </Block>

      <CreditBlock
        id="certifications"
        title="Certifications"
        singular="certification"
        list={master.certifications}
        onChange={(v) => set("certifications", v)}
        idPrefix="c"
      />
      <CreditBlock
        id="awards"
        title="Awards & activities"
        singular="item"
        hint="Publications, leadership, awards. Trimmed last when a CV is short on space."
        list={master.awards}
        onChange={(v) => set("awards", v)}
        idPrefix="a"
        withDetail
      />
    </div>
  );

  return (
    <div className="grid gap-5 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-6">
      <div className="hidden lg:block">
        <SectionNav active={active} onGo={go} variant="rail" />
      </div>
      <div className="min-w-0 space-y-4">
        <div className="lg:hidden">
          <SectionNav active={active} onGo={go} variant="strip" />
        </div>
        <div className="surface p-5 sm:p-6">{form}</div>
      </div>
    </div>
  );
}

function CreditBlock({
  id,
  title,
  singular,
  hint,
  list,
  onChange,
  idPrefix,
  withDetail,
}: {
  id: MasterSectionId;
  title: string;
  singular: string;
  hint?: string;
  list: MasterCredit[];
  onChange: (next: MasterCredit[]) => void;
  idPrefix: string;
  withDetail?: boolean;
}) {
  return (
    <Block
      id={id}
      title={title}
      hint={hint}
      count={list.length}
      onAdd={() => onChange([...list, { id: uid(idPrefix), title: "", org: "", year: "", detail: "" }])}
      addLabel={`Add ${singular}`}
    >
      <div>
        {list.map((c, i) => (
          <div key={c.id} className="space-y-2 border-b border-border/70 py-3 last:border-b-0">
            <div className="flex items-start gap-2">
              <TextField className="min-w-0 flex-1" label="Title" value={c.title} onChange={(v) => onChange(replaceAt(list, i, { ...c, title: v }))} />
              <TextField className="w-40 shrink-0" label="Issuer" value={c.org} onChange={(v) => onChange(replaceAt(list, i, { ...c, org: v }))} />
              <TextField className="w-20 shrink-0" label="Year" value={c.year} onChange={(v) => onChange(replaceAt(list, i, { ...c, year: v }))} />
              <Button type="button" variant="ghost" size="icon-sm" className="mt-6 text-muted-foreground hover:text-destructive" aria-label={`Remove ${singular} ${i + 1}`} onClick={() => onChange(list.filter((_, idx) => idx !== i))}>
                <Trash2 />
              </Button>
            </div>
            {withDetail ? (
              <TextField label="Detail" value={c.detail ?? ""} onChange={(v) => onChange(replaceAt(list, i, { ...c, detail: v }))} placeholder="Venue, what you did…" />
            ) : null}
          </div>
        ))}
      </div>
    </Block>
  );
}
