import { useCallback, useState } from "react";
import { Building2, Globe, Newspaper } from "lucide-react";
import { CompanyDetailView, CompanyListView } from "@/pages/CompaniesPage";
import { PortalsPage } from "@/pages/PortalsPage";
import { PageHeader } from "@/components/PageHeader";
import { Segmented } from "@/components/ui/segmented";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import type { SourceKind } from "@/lib/routing";

/**
 * Everything the app pulls jobs from: companies you follow, their career
 * pages, and job boards. Company details open in a slide-over so the list
 * keeps its place.
 */
export function SourcesPage({
  kind,
  slug,
  onKindChange,
  onOpenSlug,
  onClearSlug,
  refreshSignal,
  registerSearchFocus,
}: {
  kind: SourceKind;
  slug?: string;
  onKindChange: (kind: SourceKind) => void;
  onOpenSlug: (slug: string) => void;
  onClearSlug: () => void;
  refreshSignal?: number;
  registerSearchFocus?: (fn: () => void) => void;
}) {
  const [companiesRefresh, setCompaniesRefresh] = useState(0);
  const bumpCompanies = useCallback(() => {
    setCompaniesRefresh((n) => n + 1);
  }, []);

  return (
    <>
      <PageHeader
        eyebrow="Sources"
        title="Where jobs come from"
        description="Follow companies, manage the career pages and job boards scans read from."
        actions={
          <div data-tour="sources-tabs">
            <Segmented
              ariaLabel="Source type"
              value={kind}
              onChange={onKindChange}
              items={[
                { id: "companies", label: "Companies", icon: <Building2 className="size-3.5" /> },
                { id: "pages", label: "Career pages", icon: <Globe className="size-3.5" /> },
                { id: "boards", label: "Job boards", icon: <Newspaper className="size-3.5" /> },
              ]}
            />
          </div>
        }
      />

      {kind === "companies" ? (
        <CompanyListView
          onOpenSlug={onOpenSlug}
          registerSearchFocus={registerSearchFocus}
          refreshSignal={companiesRefresh}
        />
      ) : (
        <PortalsPage
          key={kind}
          kind={kind === "pages" ? "tracked_companies" : "job_boards"}
          refreshSignal={refreshSignal}
          registerSearchFocus={registerSearchFocus}
        />
      )}

      <Sheet open={Boolean(slug)} onOpenChange={(open) => !open && onClearSlug()}>
        <SheetContent className="max-w-none overflow-y-auto p-6 sm:max-w-4xl">
          <SheetTitle className="sr-only">Company details</SheetTitle>
          <SheetDescription className="sr-only">
            Tracking, jobs and activity for this company.
          </SheetDescription>
          {slug ? (
            <CompanyDetailView
              key={slug}
              slug={slug}
              onBack={onClearSlug}
              onMutated={bumpCompanies}
            />
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
