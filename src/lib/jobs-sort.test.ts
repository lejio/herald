import { describe, expect, it } from "vitest";
import type { InboxJob } from "../api";
import {
  defaultJobsSort,
  sortInboxJobs,
  toggleJobsSort,
} from "./jobs-sort";

function job(partial: Partial<InboxJob> & { id: number }): InboxJob {
  return {
    line: partial.id,
    done: false,
    url: `https://jobs.example.com/${partial.id}`,
    company: "Acme",
    role: "Engineer",
    ...partial,
  };
}

describe("jobs-sort", () => {
  it("defaults to score desc outside inbox", () => {
    expect(defaultJobsSort("inbox")).toBeNull();
    expect(defaultJobsSort("evaluate")).toEqual({ key: "score", dir: "desc" });
  });

  it("toggles direction on the same key", () => {
    expect(toggleJobsSort(null, "score")).toEqual({ key: "score", dir: "desc" });
    expect(toggleJobsSort({ key: "score", dir: "desc" }, "score")).toEqual({
      key: "score",
      dir: "asc",
    });
    expect(toggleJobsSort({ key: "score", dir: "asc" }, "job")).toEqual({
      key: "job",
      dir: "desc",
    });
  });

  it("sorts by score with missing scores last when desc", () => {
    const jobs = [
      job({ id: 1, score: 3 }),
      job({ id: 2 }),
      job({ id: 3, score: 4.5 }),
    ];
    const sorted = sortInboxJobs(jobs, { key: "score", dir: "desc" });
    expect(sorted.map((j) => j.id)).toEqual([3, 1, 2]);
  });

  it("sorts by role then company", () => {
    const jobs = [
      job({ id: 1, role: "Zebra", company: "A" }),
      job({ id: 2, role: "Alpha", company: "B" }),
      job({ id: 3, role: "Alpha", company: "A" }),
    ];
    const sorted = sortInboxJobs(jobs, { key: "job", dir: "asc" });
    expect(sorted.map((j) => j.id)).toEqual([3, 2, 1]);
  });
});
