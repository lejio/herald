import type { ApplyField, ProfileAnswer } from "@/api";

/** Same EEO / self-ID gate as apply-plan — never suggest pinning these. */
const SENSITIVE_RX =
  /\b(race|ethnic|gender|sex\b|disability|veteran|lgbt|sexual orientation|hispanic|latin|pronoun|self.?identif|eeo|equal opportunity|protected veteran)\b/i;

/** Labels that profile autofill / structured fields already cover. */
const PROFILE_BASIC_RX =
  /\b(first\s*name|last\s*name|full\s*name|middle\s*name|preferred\s*name|email|e-?mail|phone|mobile|tel|linkedin|github|portfolio|website|url|address|city|state|zip|postal|country|date of birth|dob|password)\b/i;

/** Questions that are typically reusable across applications. */
const REUSABLE_RX =
  /\b(why|motivat|interest|salary|compensat|expect|strength|weakness|tell us about|about yourself|experience|cover\s*letter|summary|notice|availab|start\s*date|relocat|sponsor|authoriz|work\s*auth|visa|referr|hear about|greatest|accomplish|challenge|remote|hybrid|on-?site|work\s*mode|willing)\b/i;

const MAX_SUGGESTIONS = 4;
const MIN_VALUE_LEN = 20;

export type PinSuggestion = {
  fieldIndex: number;
  question: string;
  answer: string;
  score: number;
};

export function normalizeQuestion(q: string): string {
  return q
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fieldLabel(f: ApplyField): string {
  return (f.label || f.name || "").trim();
}

function fieldValue(f: ApplyField): string {
  if (typeof f.value === "boolean") return f.value ? "true" : "false";
  return String(f.value ?? "").trim();
}

/**
 * Pick a few filled free-text fields worth saving into the profile answer bank.
 * Pure heuristics — no LLM.
 */
export function suggestPinAnswers(
  fields: ApplyField[],
  bank: ProfileAnswer[],
  opts?: { dismissed?: Iterable<number>; limit?: number },
): PinSuggestion[] {
  const dismissed = new Set(opts?.dismissed ?? []);
  const limit = opts?.limit ?? MAX_SUGGESTIONS;
  const bankKeys = new Set(
    bank.map((a) => normalizeQuestion(a.question)).filter(Boolean),
  );

  const scored: PinSuggestion[] = [];

  for (const f of fields) {
    if (dismissed.has(f.index)) continue;
    if (f.kind !== "text" && f.kind !== "textarea") continue;

    const question = fieldLabel(f);
    const answer = fieldValue(f);
    if (!question || !answer) continue;
    if (answer.length < MIN_VALUE_LEN && f.kind !== "textarea") continue;
    if (f.kind === "textarea" && answer.length < 8) continue;

    const hay = `${question} ${f.name || ""}`;
    if (SENSITIVE_RX.test(hay)) continue;
    if (PROFILE_BASIC_RX.test(hay)) continue;

    const key = normalizeQuestion(question);
    if (!key || bankKeys.has(key)) continue;

    let score = 0;
    if (f.kind === "textarea") score += 3;
    if (answer.length >= 80) score += 2;
    else if (answer.length >= MIN_VALUE_LEN) score += 1;
    if (REUSABLE_RX.test(hay)) score += 4;
    if (f.required) score += 1;

    // Skip low-signal short text fields with no reusable cue.
    if (score < 2) continue;

    scored.push({ fieldIndex: f.index, question, answer, score });
  }

  scored.sort((a, b) => b.score - a.score || a.fieldIndex - b.fieldIndex);
  return scored.slice(0, limit);
}

const MAX_ANSWERS = 50;

/** Upsert a Q/A into the bank by normalized question. Caps at 50. */
export function upsertAnswer(
  bank: ProfileAnswer[],
  entry: { question: string; answer: string; id?: string },
): ProfileAnswer[] {
  const key = normalizeQuestion(entry.question);
  if (!key && !entry.answer.trim()) return bank;

  const nextId = () => entry.id || `a${Date.now().toString(36)}`;
  const idx = bank.findIndex((a) => normalizeQuestion(a.question) === key && key);

  if (idx >= 0) {
    const copy = bank.slice();
    copy[idx] = {
      ...copy[idx],
      question: entry.question.trim() || copy[idx].question,
      answer: entry.answer,
    };
    return copy;
  }

  return [...bank, { id: nextId(), question: entry.question.trim(), answer: entry.answer }].slice(
    0,
    MAX_ANSWERS,
  );
}
