import { describe, expect, it } from "vitest";
import {
  applyRunProgress,
  applyRunTitle,
  createApplyRun,
} from "./apply-run";

describe("createApplyRun", () => {
  it("dedupes and keeps order", () => {
    const run = createApplyRun([3, 1, 3, 2]);
    expect(run.jobIds).toEqual([3, 1, 2]);
    expect(run.startedAt).toBeTruthy();
    expect(run.kind).toBe("focused");
  });

  it("stores Apply selected as the run kind", () => {
    const run = createApplyRun([4, 5], "selected");
    expect(run.kind).toBe("selected");
    expect(applyRunTitle(run)).toBe("Apply selected");
  });

  it("rejects an empty queue", () => {
    expect(() => createApplyRun([])).toThrow(/at least one/i);
  });
});

describe("applyRunProgress", () => {
  const run = createApplyRun([10, 20, 30]);

  it("returns null without a run", () => {
    expect(applyRunProgress(null, 10)).toBeNull();
  });

  it("tracks position and next id", () => {
    expect(applyRunProgress(run, 10)).toMatchObject({
      index: 0,
      current: 1,
      total: 3,
      nextId: 20,
      isLast: false,
    });
    expect(applyRunProgress(run, "20")).toMatchObject({
      index: 1,
      current: 2,
      nextId: 30,
      isLast: false,
    });
    expect(applyRunProgress(run, 30)).toMatchObject({
      index: 2,
      current: 3,
      nextId: null,
      isLast: true,
    });
  });

  it("marks unknown job ids as out of run", () => {
    expect(applyRunProgress(run, 99)?.index).toBe(-1);
  });
});
