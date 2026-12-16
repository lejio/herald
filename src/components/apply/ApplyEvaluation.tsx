import { useEffect, useState } from "react";
import { api, type InboxJob, type JobEvaluation } from "@/api";

export function ApplyEvaluation({ job }: { job: InboxJob }) {
  const [evaluation, setEvaluation] = useState<JobEvaluation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setEvaluation(null);
    setLoading(true);
    setError(null);
    if (job.id == null) {
      setLoading(false);
      return () => { cancelled = true; };
    }
    void api.getJobEvaluation(job.id).then(({ evaluation: result }) => {
      if (!cancelled) setEvaluation(result);
    }).catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : String(err));
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [job.id]);

  if (loading) return <p role="status" className="text-xs text-muted-foreground">Loading evaluation…</p>;
  if (error) return <p role="alert" className="text-xs text-destructive">Couldn&apos;t load evaluation: {error}</p>;
  if (!evaluation) return <p className="text-xs text-muted-foreground">This job has no evaluation yet.</p>;

  const summary = evaluation.summary;
  const eligibility = summary?.eligibility?.replace(/_/g, " ");
  return (
    <div className="space-y-4 text-xs leading-relaxed" data-testid="apply-evaluation">
      <div>
        <p className="text-sm font-semibold">{evaluation.score == null ? "Unscored" : `${evaluation.score}/5`} · {evaluation.action || summary?.finalDecision || "Evaluation"}</p>
        {evaluation.verdict ? <p className="text-muted-foreground">{evaluation.verdict}</p> : null}
      </div>
      {summary?.requirementMatches?.length ? (
        <section>
          <h3 className="font-semibold">Requirements</h3>
          <ul className="mt-1 space-y-2">
            {summary.requirementMatches.map((item, i) => (
              <li key={`${item.requirement}-${i}`} className="rounded-md border border-border p-2">
                <p className="font-medium">{item.requirement} · {item.match || "unverified"}</p>
                <p className="text-muted-foreground">{item.priority || "Requirement"}{item.jdEvidence ? ` · JD: “${item.jdEvidence}”` : ""}</p>
                {item.candidateEvidence ? <p>Evidence: {item.candidateEvidence}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {eligibility ? <p><span className="font-semibold">Eligibility:</span> {eligibility}{summary?.eligibilityReason ? ` — ${summary.eligibilityReason}` : ""}</p> : null}
      {summary?.confidence ? <p><span className="font-semibold">Confidence:</span> {summary.confidence}{summary.confidenceReason ? ` — ${summary.confidenceReason}` : ""}</p> : null}
      {summary?.hardStops?.length ? <p><span className="font-semibold">Hard stops:</span> {summary.hardStops.join("; ")}</p> : null}
      {summary?.softGaps?.length ? <p><span className="font-semibold">Gaps:</span> {summary.softGaps.join("; ")}</p> : null}
      {evaluation.reportMd ? <details><summary className="cursor-pointer font-medium">Full report</summary><pre className="mt-2 whitespace-pre-wrap break-words font-mono text-[11px]">{evaluation.reportMd}</pre></details> : null}
    </div>
  );
}
