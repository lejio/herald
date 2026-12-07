import { useEffect, useMemo, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { api, InboxJob } from "../api";
import { CompanyLogo } from "@/components/CompanyLogo";
import { ErrorBanner } from "@/components/ErrorBanner";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function InboxPage() {
  const [jobs, setJobs] = useState<InboxJob[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function refresh() {
    setError(null);
    const res = await api.inbox(false);
    setJobs(res.jobs);
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return jobs;
    return jobs.filter((j) =>
      [j.company, j.role, j.location, j.url, j.compensation]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q)),
    );
  }, [jobs, query]);

  async function act(url: string, action: "done" | "remove") {
    setBusy(true);
    setError(null);
    try {
      await api.updateInbox({ url, action });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Inbox"
        description={`${filtered.length}${filtered.length !== jobs.length ? ` of ${jobs.length}` : ""} pending`}
        actions={
          <>
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search…"
              className="w-44"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => refresh()}
            >
              <RefreshCw />
              Refresh
            </Button>
          </>
        }
      />
      <ErrorBanner message={error} />

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          Inbox is empty. Add portals and run a scan.
        </div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card/40">
          {filtered.map((job) => {
            const meta = [job.location, job.compensation, job.postedAt]
              .filter(Boolean)
              .join(" · ");
            return (
              <li
                key={`${job.line}-${job.url}`}
                className="group flex items-center gap-3 px-3 py-2.5"
              >
                <CompanyLogo name={job.company || "?"} size={20} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">
                    <a
                      href={job.url}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:underline"
                    >
                      <span className="font-medium">{job.company || "—"}</span>
                      <span className="text-muted-foreground">
                        {" "}
                        · {job.role || job.url}
                      </span>
                    </a>
                  </p>
                  {meta ? (
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {meta}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-0.5 opacity-70 transition-opacity group-hover:opacity-100">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => act(job.url, "done")}
                  >
                    <Check />
                    Done
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    onClick={() => act(job.url, "remove")}
                    aria-label="Remove"
                  >
                    <X />
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
