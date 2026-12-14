import { describe, expect, it } from "vitest";
import type { ApplyField, ProfileAnswer } from "@/api";
import {
  normalizeQuestion,
  suggestPinAnswers,
  upsertAnswer,
} from "./suggest-pin-answers";

function field(partial: Partial<ApplyField> & Pick<ApplyField, "index" | "kind" | "label">): ApplyField {
  return {
    name: "",
    required: false,
    value: "",
    ...partial,
  };
}

describe("normalizeQuestion", () => {
  it("lowercases and strips punctuation", () => {
    expect(normalizeQuestion("Why do you want to work here?")).toBe(
      "why do you want to work here",
    );
  });
});

describe("suggestPinAnswers", () => {
  const bank: ProfileAnswer[] = [];

  it("suggests reusable free-text answers", () => {
    const fields = [
      field({
        index: 0,
        kind: "textarea",
        label: "Why do you want to work here?",
        value: "I admire the mission and the product craft.",
      }),
      field({
        index: 1,
        kind: "text",
        label: "Email",
        value: "me@example.com",
      }),
    ];
    const out = suggestPinAnswers(fields, bank);
    expect(out).toHaveLength(1);
    expect(out[0].question).toMatch(/why/i);
  });

  it("skips EEO / sensitive labels", () => {
    const fields = [
      field({
        index: 0,
        kind: "textarea",
        label: "Gender / self-identification",
        value: "Prefer not to say, but here is a long enough answer.",
      }),
    ];
    expect(suggestPinAnswers(fields, bank)).toEqual([]);
  });

  it("skips questions already in the bank", () => {
    const fields = [
      field({
        index: 0,
        kind: "textarea",
        label: "What is your greatest strength?",
        value: "I ship carefully and communicate clearly with stakeholders.",
      }),
    ];
    const existing: ProfileAnswer[] = [
      { id: "a1", question: "What is your greatest strength?", answer: "Prior answer" },
    ];
    expect(suggestPinAnswers(fields, existing)).toEqual([]);
  });

  it("respects dismissed field indexes", () => {
    const fields = [
      field({
        index: 3,
        kind: "textarea",
        label: "Tell us about yourself.",
        value: "Software engineer with product sense and a bias for shipping.",
      }),
    ];
    expect(suggestPinAnswers(fields, bank, { dismissed: [3] })).toEqual([]);
  });

  it("caps suggestions", () => {
    const fields = Array.from({ length: 6 }, (_, i) =>
      field({
        index: i,
        kind: "textarea",
        label: `Why company ${i}?`,
        value: `I want to join for reason number ${i} which is detailed enough.`,
      }),
    );
    expect(suggestPinAnswers(fields, bank, { limit: 4 })).toHaveLength(4);
  });
});

describe("upsertAnswer", () => {
  it("appends a new answer", () => {
    const next = upsertAnswer([], { question: "Salary?", answer: "120k" });
    expect(next).toHaveLength(1);
    expect(next[0].answer).toBe("120k");
  });

  it("updates by normalized question", () => {
    const bank: ProfileAnswer[] = [
      { id: "a1", question: "Salary expectations?", answer: "100k" },
    ];
    const next = upsertAnswer(bank, {
      question: "Salary expectations!",
      answer: "130k",
    });
    expect(next).toHaveLength(1);
    expect(next[0].id).toBe("a1");
    expect(next[0].answer).toBe("130k");
  });
});
