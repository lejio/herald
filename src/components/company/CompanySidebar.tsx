import { useMemo, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { CompanyDetail, CompanyHistoryEvent } from "@/api";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { navigate } from "@/lib/routing";
import {
  buildCalendar,
  formatShortDate,
  relativeDay,
  STATUS_STYLES,
  trackingUsage,
} from "@/lib/company";
import { EmptyState, Panel, PanelHeader, Pill, UsageMeter } from "./primitives";

/* ----------------------------- Tracking ---------------------------- */

function UsageRow({
  label,
  used,
  limit,
  ratio,
}: {
  label: string;
  used: number;
  limit: number;
  ratio: number;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {used} <span className="text-muted-foreground">/ {limit}</span>
        </span>
      </div>
      <UsageMeter ratio={ratio} label={label} />
    </div>
  );
}

export function TrackingCard({
  company,
  onEdit,
}: {
  company: CompanyDetail;
  onEdit: () => void;
}) {
  const usage = trackingUsage(company);
  return (
    <Panel>
      <PanelHeader
        title="Application limits"
        actions={
          <Pill tone={company.useDefaults ? "neutral" : "good"}>
            {company.useDefaults ? "Default" : "Custom"}
          </Pill>
        }
      />
      <div className="space-y-4 px-4 pt-4 pb-4">
        <UsageRow
          label="Lifetime"
          used={usage.lifetime.used}
          limit={usage.lifetime.limit}
          ratio={usage.lifetime.ratio}
        />
        {usage.period ? (
          <UsageRow
            label={`Last ${usage.period.days} days`}
            used={usage.period.used}
            limit={usage.period.limit}
            ratio={usage.period.ratio}
          />
        ) : (
          <p className="text-xs text-muted-foreground">No period cap.</p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          <p className="text-xs text-muted-foreground">
            {company.useDefaults
              ? "Following your default preference."
              : "Custom limits for this company."}
          </p>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="xs" onClick={() => navigate({ section: "settings", part: "tracking" })}>
              Defaults
              <ArrowUpRight />
            </Button>
            <Button type="button" variant="outline" size="xs" onClick={onEdit}>
              Edit
            </Button>
          </div>
        </div>
      </div>
    </Panel>
  );
}

/* ----------------------------- Calendar ---------------------------- */

const WEEKS = 12;

export function ApplicationCalendar({ company }: { company: CompanyDetail }) {
  const { cells, total } = useMemo(
    () => buildCalendar(company.jobs.map((j) => j.appliedAt), new Date(), WEEKS),
    [company.jobs],
  );
  return (
    <Panel>
      <PanelHeader
        title="Application calendar"
        description={
          total
            ? `${total} application${total === 1 ? "" : "s"} in the last ${WEEKS} weeks`
            : `No applications in the last ${WEEKS} weeks`
        }
      />
      <div className="px-4 pt-3 pb-4">
        <div
          role="img"
          aria-label={`Applications per day for the last ${WEEKS} weeks: ${total} total`}
          className="grid grid-flow-col grid-rows-7 gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${WEEKS}, minmax(0, 1fr))` }}
        >
          {cells.map((c) => (
            <span
              key={c.key}
              title={
                c.future
                  ? undefined
                  : `${formatShortDate(`${c.key}T12:00:00`)} · ${c.count} application${c.count === 1 ? "" : "s"}`
              }
              className={cn(
                "aspect-square rounded-[3px]",
                c.future
                  ? "bg-transparent"
                  : c.count === 0
                    ? "bg-muted"
                    : c.count === 1
                      ? "bg-status-applied/60"
                      : "bg-status-applied",
              )}
            />
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between text-[11px] text-muted-foreground">
          <span>{WEEKS} weeks</span>
          <span className="flex items-center gap-1.5">
            None
            <i className="size-2.5 rounded-[3px] bg-muted" />
            <i className="size-2.5 rounded-[3px] bg-status-applied/60" />
            <i className="size-2.5 rounded-[3px] bg-status-applied" />
            More
          </span>
        </div>
      </div>
    </Panel>
  );
}

/* ----------------------------- Timeline ---------------------------- */

const TIMELINE_PREVIEW = 6;

function eventTitle(e: CompanyHistoryEvent): string {
  const label = STATUS_STYLES[e.to]?.label ?? e.to;
  return e.role ? `${label} · ${e.role}` : label;
}

export function ActivityTimeline({ company }: { company: CompanyDetail }) {
  const [all, setAll] = useState(false);
  const events = company.history;
  const shown = all ? events : events.slice(0, TIMELINE_PREVIEW);
  return (
    <Panel>
      <PanelHeader title="Activity" description="Status changes for this company" />
      {events.length ? (
        <div className="px-4 pt-3 pb-4">
          <ol className="relative space-y-3.5 border-l border-border pl-4">
            {shown.map((e) => (
              <li key={e.id} className="relative">
                <span
                  className={cn(
                    "absolute top-1.5 -left-[21px] size-2 rounded-full ring-4 ring-card",
                    STATUS_STYLES[e.to]?.dot ?? "bg-muted-foreground",
                  )}
                />
                <p className="line-clamp-2 text-sm leading-snug">{eventTitle(e)}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {formatShortDate(e.at)}
                  {relativeDay(e.at) ? ` · ${relativeDay(e.at)}` : ""}
                </p>
              </li>
            ))}
          </ol>
          {events.length > TIMELINE_PREVIEW ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="mt-3"
              onClick={() => setAll((v) => !v)}
            >
              {all ? "Show less" : `Show ${events.length - TIMELINE_PREVIEW} more`}
            </Button>
          ) : null}
        </div>
      ) : (
        <EmptyState
          title="No activity yet"
          description="Applying to or skipping a role will be recorded here."
          className="py-8"
        />
      )}
    </Panel>
  );
}

/* ------------------------------ Notes ------------------------------ */

export function NotesCard({
  notes,
  onEdit,
}: {
  notes: string;
  onEdit: () => void;
}) {
  return (
    <Panel>
      <PanelHeader
        title="Notes"
        actions={
          <Button type="button" variant="ghost" size="xs" onClick={onEdit}>
            {notes ? "Edit" : "Add"}
          </Button>
        }
      />
      <div className="px-4 pt-2 pb-4">
        {notes ? (
          <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">
            {notes}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">
            Referrals, contacts, or anything worth remembering.
          </p>
        )}
      </div>
    </Panel>
  );
}
