import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { api, type ScanFoundOffer } from "../api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

export function ScanFoundJobs({
  offers,
  running,
  onOfferAdded,
  onGoInbox,
}: {
  offers: ScanFoundOffer[];
  running?: boolean;
  onOfferAdded?: (offer: ScanFoundOffer, inboxCount?: number) => void;
  onGoInbox?: () => void;
}) {
  const [busyUrl, setBusyUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (offers.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
        {running
          ? "Matching jobs will appear here as the scanner finds them."
          : "No jobs found in this scan."}
      </div>
    );
  }

  async function addOffer(offer: ScanFoundOffer) {
    setBusyUrl(offer.url);
    setError(null);
    try {
      await api.captureJob({
        url: offer.url,
        company: offer.company,
        role: offer.title,
      });
      const counts = await api.jobs("inbox").catch(() => null);
      onOfferAdded?.(
        { ...offer, inInbox: true },
        counts?.counts?.inbox,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUrl(null);
    }
  }

  const pending = offers.filter((o) => !o.inInbox).length;

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium">
          Found jobs{" "}
          <span className="font-mono text-muted-foreground">
            {offers.length}
          </span>
          {pending > 0 ? (
            <span className="ml-2 text-xs font-normal text-muted-foreground">
              {pending} not in inbox
            </span>
          ) : null}
        </h2>
        {onGoInbox ? (
          <Button type="button" variant="ghost" size="xs" onClick={onGoInbox}>
            Open inbox
          </Button>
        ) : null}
      </div>
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : null}
      <ScrollArea className="h-72 rounded-xl border border-border bg-card/40">
        <ul className="divide-y divide-border">
          {offers.map((offer) => {
            const meta = [offer.location, offer.postedAt, offer.source]
              .filter(Boolean)
              .join(" · ");
            return (
              <li
                key={offer.url}
                className="flex items-center gap-3 px-3 py-2.5"
              >
                <CompanyLogo name={offer.company || "?"} size={20} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    <a
                      href={offer.url}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:underline"
                    >
                      <span className="font-medium">
                        {offer.title || "Role"}
                      </span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {offer.company || "Unknown"}
                      </span>
                    </a>
                  </p>
                  {meta ? (
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {meta}
                    </p>
                  ) : null}
                </div>
                {offer.inInbox ? (
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 shrink-0 text-[11px] text-muted-foreground",
                    )}
                  >
                    <Check className="size-3" />
                    Inbox
                  </span>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busyUrl === offer.url}
                    onClick={() => addOffer(offer)}
                  >
                    <Plus />
                    Add
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </ScrollArea>
    </section>
  );
}
