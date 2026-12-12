import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  listWorkers: vi.fn(),
  getWorker: vi.fn(),
}));

vi.mock("@/api", () => ({
  api: {
    listWorkers: mocks.listWorkers,
    getWorker: mocks.getWorker,
  },
}));

import {
  finishEvalSession,
  getEvalSession,
  pushEvalLog,
  pushEvalPhase,
  reattachEvalWorkers,
  resetEvalSessionsForTests,
  setEvalWorkerId,
  startEvalSession,
} from "./eval-session";

describe("eval-session", () => {
  beforeEach(() => {
    resetEvalSessionsForTests();
    vi.clearAllMocks();
  });

  it("keeps progress for a job after a simulated remount", () => {
    startEvalSession(42);
    pushEvalPhase(42, "preparing");
    pushEvalPhase(42, "running", { provider: "chatgpt" });
    pushEvalLog(42, "stdout", "Moved job to Evaluate stage");
    setEvalWorkerId(42, "abc123");

    // Remount: read from the module store (not React state).
    const restored = getEvalSession(42);
    expect(restored).not.toBeNull();
    expect(restored?.status).toBe("running");
    expect(restored?.phase).toBe("running");
    expect(restored?.workerId).toBe("abc123");
    expect(restored?.log.some((l) => l.line.includes("Moved job"))).toBe(true);
    expect(restored?.events.some((e) => e.label === "Running model")).toBe(
      true,
    );
  });

  it("finishes with evaluation and marks done", () => {
    startEvalSession(7);
    pushEvalPhase(7, "saving");
    finishEvalSession(7, {
      evaluation: {
        id: 1,
        jobId: 7,
        score: 4,
        verdict: "Strong fit",
        action: "apply",
      },
      workerId: "w1",
    });
    const done = getEvalSession(7);
    expect(done?.status).toBe("done");
    expect(done?.phase).toBe("done");
    expect(done?.evaluation?.score).toBe(4);
  });

  it("does not let an empty done clobber a prior error", () => {
    startEvalSession(3);
    finishEvalSession(3, { error: "boom" });
    finishEvalSession(3, { evaluation: null, workerId: "late" });
    const session = getEvalSession(3);
    expect(session?.status).toBe("error");
    expect(session?.error).toBe("boom");
    expect(session?.workerId).toBe("late");
  });

  it("hydrates from listWorkers on reattach", async () => {
    mocks.listWorkers.mockResolvedValue({
      workers: [
        {
          id: "w-eval",
          kind: "evaluate",
          status: "running",
          phase: "running",
          jobId: 99,
          startedAt: "2026-01-01T00:00:00Z",
          finishedAt: null,
          error: null,
          result: null,
          log: [
            {
              ts: "2026-01-01T00:00:01Z",
              stream: "stdout",
              line: "Moved job to Evaluate stage",
            },
          ],
        },
      ],
    });

    await reattachEvalWorkers(99);
    const session = getEvalSession(99);
    expect(session?.workerId).toBe("w-eval");
    expect(session?.phase).toBe("running");
    expect(session?.status).toBe("running");
    expect(session?.log).toHaveLength(1);
  });
});
