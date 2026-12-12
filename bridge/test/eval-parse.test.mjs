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

  it("enriches with score band action", () => {
    const md = extractReportMarkdown(REPORT);
    const meta = enrichEvaluationMeta({ score: 4.2, reportMd: md });
    assert.equal(meta.band?.id, "apply");
    assert.equal(meta.action, "Apply");
  });
});
