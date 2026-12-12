import { describe, expect, it } from "vitest";
import {
  isTimelineLogLine,
  phaseLabel,
  phaseProgress,
  timelineEventFromLog,
  timelineEventFromPhase,
} from "./eval-progress";

describe("eval-progress", () => {
  it("maps phases to progress percent", () => {
    expect(phaseProgress("starting")).toBe(5);
    expect(phaseProgress("preparing")).toBe(15);
    expect(phaseProgress("running")).toBe(45);
    expect(phaseProgress("parsing")).toBe(75);
    expect(phaseProgress("saving")).toBe(90);
    expect(phaseProgress("done")).toBe(100);
    expect(phaseProgress("error")).toBe(100);
    expect(phaseProgress(null)).toBe(0);
  });

  it("labels phases for the timeline", () => {
    expect(phaseLabel("preparing")).toBe("Preparing");
    expect(phaseLabel("running")).toBe("Running model");
    expect(phaseLabel("done")).toBe("Done");
  });

  it("keeps only meaningful log lines on the timeline", () => {
    expect(isTimelineLogLine("Moved job to Evaluate stage")).toBe(true);
    expect(isTimelineLogLine("Score: 4 · apply")).toBe(true);
    expect(isTimelineLogLine("# Fit report\nLots of model dump")).toBe(false);
    expect(
      timelineEventFromLog("Moved job to Evaluate stage")?.label,
    ).toBe("Moved job to Evaluate stage");
    expect(timelineEventFromLog("random stdout")).toBeNull();
  });

  it("builds phase timeline events with optional detail", () => {
    const running = timelineEventFromPhase("running", "2026-01-01T00:00:00Z", {
      provider: "chatgpt",
    });
    expect(running.label).toBe("Running model");
    expect(running.detail).toBe("Provider: chatgpt");

    const done = timelineEventFromPhase("done", "2026-01-01T00:00:01Z", {
      score: 4,
      action: "apply",
    });
    expect(done.detail).toBe("Score 4/5 · apply");
  });
});
