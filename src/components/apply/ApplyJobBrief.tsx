import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, Loader2, RefreshCw } from "lucide-react";
import {
  api,
  type InboxJob,
  type JobDetail,
  type JobDetailBlock,
  type JobDetailSection,
} from "@/api";
import { Button } from "@/components/ui/button";

function Blocks({ blocks }: { blocks: JobDetailBlock[] }) {
  return (
    <div className="space-y-2">
      {blocks.map((b, i) => {
        if (b.type === "ul") {
          return (
            <ul
              key={i}
              className="list-disc space-y-1 pl-4 text-[13px] leading-relaxed marker:text-muted-foreground"
            >
              {b.items.map((item, j) => (
                <li key={j}>{item}</li>
              ))}
            </ul>
          );
        }
        if (b.type === "h") {
          return (
            <h4 key={i} className="pt-1 text-xs font-medium text-foreground">
              {b.text}
            </h4>
          );
        }
        return (
          <p key={i} className="text-[13px] leading-relaxed">
            {b.text}
          </p>
        );
      })}
    </div>
  );
}

function Section({
  section,
  open,
  onToggle,
}: {
  section: JobDetailSection;
  open: boolean;
  onToggle: () => void;
}) {
  const Icon = open ? ChevronDown : ChevronRight;
  return (
    <section className="border-t border-border pt-2 first:border-t-0 first:pt-0">
      <button
        type="button"
        className="flex w-full items-center gap-1 text-left text-[11px] font-medium tracking-wide text-muted-foreground uppercase hover:text-foreground"
        aria-expanded={open}
        onClick={onToggle}
      >
        <Icon className="size-3" aria-hidden />
        {section.title}
      </button>
      {open ? (
        <div className="mt-1.5">
          <Blocks blocks={section.blocks} />
        </div>
      ) : null}
    </section>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading job description">
      {[90, 100, 75, 95, 60].map((w, i) => (
        <div
          key={i}
          className="h-3 animate-pulse rounded bg-muted"
          style={{ width: `${w}%` }}
        />
      ))}
    </div>
  );
}

export function ApplyJobBrief({ job }: { job: InboxJob }) {
  const [detail, setDetail] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});

  async function load(refresh = false) {
    if (job.id == null) {
      setDetail(null);
      setError("Job has no id");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.jobDetail(job.id, refresh);
      setDetail(res.detail);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setDetail(null);
    setOverrides({});
    void load(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.id]);

  return (
    <div className="space-y-3" data-testid="apply-job-brief">
      <div>
        <p className="text-sm font-medium leading-snug">{job.role}</p>
        <p className="text-xs text-muted-foreground">{job.company}</p>
      </div>

      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {loading && !detail ? <Skeleton /> : null}

      {detail?.state === "closed" ? (
        <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
          <p className="font-medium">This posting appears to be closed.</p>
          {detail.evidence ? (
            <p className="mt-0.5 text-muted-foreground">{detail.evidence}</p>
          ) : null}
        </div>
      ) : null}

      {detail?.state === "miss" ? (
        <div className="rounded-md border border-border bg-muted/30 p-2.5 text-xs">
          <p className="font-medium">Couldn&apos;t load the description automatically.</p>
          <p className="mt-0.5 text-muted-foreground">
            Open the original posting from the footer if you need the full text.
          </p>
        </div>
      ) : null}

      {detail?.state === "ok"
        ? detail.sections.map((s) => (
            <Section
              key={s.id}
              section={s}
              open={overrides[s.id] ?? !s.collapsed}
              onToggle={() =>
                setOverrides((prev) => ({
                  ...prev,
                  [s.id]: !(prev[s.id] ?? !s.collapsed),
                }))
              }
            />
          ))
        : null}

      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-muted-foreground"
        disabled={loading}
        onClick={() => void load(true)}
      >
        {loading ? (
          <Loader2 className="animate-spin" />
        ) : (
          <RefreshCw />
        )}
        {detail?.state === "miss" ? "Retry" : "Refresh"}
      </Button>
    </div>
  );
}
