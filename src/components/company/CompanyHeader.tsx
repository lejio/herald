import { ArrowLeft, ExternalLink, Settings2 } from "lucide-react";
import type { CompanyDetail } from "@/api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { Button } from "@/components/ui/button";
import { normalizeUrl } from "@/lib/company";
import { Pill } from "./primitives";

function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function LinkChip({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-foreground"
    >
      {label}
      <ExternalLink className="size-3" />
    </a>
  );
}

export function CompanyHeader({
  company,
  onBack,
  onOpenSettings,
}: {
  company: CompanyDetail;
  onBack: () => void;
  onOpenSettings: () => void;
}) {
  const aliases = company.aliases.filter((a) => a !== company.name);
  // Only ever link http(s) URLs, even if older data holds something else.
  const website = normalizeUrl(company.website) || "";
  const careersUrl = normalizeUrl(company.careersUrl) || "";
  return (
    <header className="mb-5">
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" />
        Companies
      </button>

      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <CompanyLogo name={company.name} size={48} />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h1 className="truncate text-xl font-semibold tracking-tight">
                {company.name}
              </h1>
              {company.blacklisted ? (
                <Pill tone="danger">Blacklisted</Pill>
              ) : company.atLimit ? (
                <Pill tone="warn">At cap</Pill>
              ) : company.tracked ? (
                <Pill tone="good">Following</Pill>
              ) : (
                <Pill>Not following</Pill>
              )}
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
              {website ? (
                <LinkChip href={website} label={hostname(website)} />
              ) : null}
              {careersUrl ? (
                <LinkChip href={careersUrl} label="Careers page" />
              ) : null}
              {!website && !careersUrl ? (
                <span className="text-muted-foreground">
                  No website or careers link yet
                </span>
              ) : null}
              {aliases.length ? (
                <span className="text-muted-foreground">
                  Also: {aliases.join(", ")}
                </span>
              ) : null}
            </p>
          </div>
        </div>

        <Button type="button" variant="outline" onClick={onOpenSettings}>
          <Settings2 />
          Company settings
        </Button>
      </div>
    </header>
  );
}
