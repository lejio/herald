import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractReportMarkdown,
  parseScore,
  parseVerdict,
  parseMachineSummary,
  enrichEvaluationMeta,
} from "../eval-parse.mjs";

const REPORT = `<<report-md>>
# Evaluation: Acme — Engineer

## Machine Summary
\`\`\`yaml
company: Acme
role: Engineer
score: 4.2
final_decision: Apply
years_required:
  min: 3
  max: 5
years_candidate: 2.6
years_delta: -0.4
technicality: medium
technicality_fit: partial
requirement_matches:
  - requirement: Go APIs
    priority: required
    match: matched
    jd_evidence: Go required
    candidate_evidence: Acme API work
eligibility: needs_confirmation
eligibility_reason: Confirm program access
confidence: Medium
confidence_reason: Clearance policy unstated
top_strengths:
  - Platform experience
soft_gaps:
  - No Kafka
hard_stops: []
\`\`\`

## Verdict
Strong fit for platform work.
<</report-md>>
VERDICT: 4.2/5 — Strong platform fit
`;

describe("eval-parse", () => {
  it("extracts the report envelope", () => {
    const md = extractReportMarkdown(REPORT);
    assert.match(md, /Machine Summary/);
    assert.ok(!md.includes("<<report-md>>"));
  });

  it("parses score and verdict from Machine Summary", () => {
    const md = extractReportMarkdown(REPORT);
    assert.equal(parseScore(md), 4.2);
    assert.equal(parseVerdict(md), "Apply");
    const summary = parseMachineSummary(md);
    assert.equal(summary.score, 4.2);
    assert.deepEqual(summary.strengths, ["Platform experience"]);
  });

  it("parses YOE and technicality fields from Machine Summary", () => {
    const md = extractReportMarkdown(REPORT);
    const summary = parseMachineSummary(md);
    assert.deepEqual(summary.yearsRequired, { min: 3, max: 5 });
    assert.equal(summary.yearsCandidate, 2.6);
    assert.equal(summary.yearsDelta, -0.4);
    assert.equal(summary.technicality, "medium");
    assert.equal(summary.technicalityFit, "partial");
    assert.equal(summary.requirementMatches[0].candidateEvidence, "Acme API work");
    assert.equal(summary.eligibility, "needs_confirmation");
    assert.equal(summary.confidence, "Medium");
  });

  it("enriches with score band action", () => {
    const md = extractReportMarkdown(REPORT);
    const meta = enrichEvaluationMeta({ score: 4.2, reportMd: md });
    assert.equal(meta.band?.id, "apply");
    assert.equal(meta.action, "Apply");
  });
});
