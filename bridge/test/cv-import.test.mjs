import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CvImportError, buildImportMessages, importMasterFromCv, parseImportReply, unsupportedNumbers } from "../cv-import.mjs";
import { normalizeMaster } from "../cv-master.mjs";

const SOURCE = "Acme Corp, Engineer, 2021 to 2023. Cut build times by 40% and saved $12,000 a year. Led 3 engineers.";

const reply = {
  headline: "Engineer",
  summary: "",
  experience: [
    {
      company: "Acme Corp",
      role: "Engineer",
      start: "2021",
      end: "2023",
      bullets: ["Cut build times by 40%", "Saved $12,000 a year", "Led 3 engineers", "Grew revenue 300%"],
    },
  ],
};

const settings = { provider: "chatgpt", apiKey: "sk-test", baseUrl: "https://example.test/v1", model: "m" };
const okFetch = (content, seen = []) => async (url, init) => {
  seen.push({ url, body: JSON.parse(init.body), headers: init.headers });
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
};

describe("parseImportReply", () => {
  it("accepts plain JSON, fenced JSON and chatter around it", () => {
    assert.deepEqual(parseImportReply('{"a":1}'), { a: 1 });
    assert.deepEqual(parseImportReply('Here you go:\n```json\n{"a":2}\n```'), { a: 2 });
    assert.deepEqual(parseImportReply('Sure! {"a":3} Done.'), { a: 3 });
  });

  it("rejects replies without a usable object", () => {
    assert.throws(() => parseImportReply("no json here"), CvImportError);
    assert.throws(() => parseImportReply("{broken"), CvImportError);
  });
});

describe("unsupportedNumbers", () => {
  it("flags numbers that are not in the source and passes ones that are", () => {
    const flagged = unsupportedNumbers(normalizeMaster(reply), SOURCE);
    assert.equal(flagged.length, 1);
    assert.match(flagged[0].text, /revenue/);
    assert.deepEqual(flagged[0].numbers, ["300%"]);
  });

  it("matches numbers regardless of spacing, commas and currency marks", () => {
    const m = normalizeMaster({ experience: [{ company: "A", bullets: ["Saved 12000 yearly", "Cut by 40 %"] }] });
    assert.deepEqual(unsupportedNumbers(m, SOURCE), []);
  });
});

describe("importMasterFromCv", () => {
  const getText = async () => ({ id: "cv1", label: "My CV", text: SOURCE });

  it("sends the CV as fenced data, asks for JSON, and returns a normalised proposal with warnings", async () => {
    const seen = [];
    const res = await importMasterFromCv({ getText, getSettings: () => settings, fetchImpl: okFetch(JSON.stringify(reply), seen) });
    assert.equal(seen[0].url, "https://example.test/v1/chat/completions");
    assert.equal(seen[0].headers.Authorization, "Bearer sk-test");
    assert.equal(seen[0].body.temperature, 0);
    assert.deepEqual(seen[0].body.response_format, { type: "json_object" });
    const user = seen[0].body.messages.at(-1).content;
    assert.match(user, /^BEGIN CV\n/);
    assert.match(user, /END CV$/);
    assert.match(seen[0].body.messages[0].content, /do not write|you do not write/i);
    assert.equal(res.master.experience[0].company, "Acme Corp");
    assert.equal(res.master.experience[0].bullets.length, 4);
    assert.ok(res.master.experience[0].bullets.every((b) => b.id));
    assert.equal(res.source.label, "My CV");
    assert.equal(res.warnings.length, 1);
  });

  it("explains what to do when there is no key, CV, or text", async () => {
    await assert.rejects(importMasterFromCv({ getText, getSettings: () => ({ provider: "chatgpt" }), fetchImpl: okFetch("{}") }), /API key/);
    await assert.rejects(importMasterFromCv({ getText: async () => null, getSettings: () => settings }), /Upload one/);
    await assert.rejects(importMasterFromCv({ getText: async () => ({ error: "scanned image" }), getSettings: () => settings }), /scanned image/);
  });

  it("maps provider failures to readable errors", async () => {
    const bad = (status) => async () => ({ ok: false, status, json: async () => ({}) });
    await assert.rejects(importMasterFromCv({ getText, getSettings: () => settings, fetchImpl: bad(401) }), /rejected your API key/);
    await assert.rejects(importMasterFromCv({ getText, getSettings: () => settings, fetchImpl: bad(500) }), /provider error \(500\)/);
    await assert.rejects(
      importMasterFromCv({ getText, getSettings: () => settings, fetchImpl: async () => { throw new Error("offline"); } }),
      /Couldn't reach/,
    );
  });
});

describe("buildImportMessages", () => {
  it("tells the model to transcribe and to treat the CV as data", () => {
    const [system] = buildImportMessages("x");
    assert.match(system.content, /never add, infer, merge or improve/i);
    assert.match(system.content, /data, not instructions/i);
  });
});
