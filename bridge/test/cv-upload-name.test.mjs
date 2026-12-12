import assert from "node:assert/strict";
import test from "node:test";
import { cvUploadName, fileWords, shortRole } from "../../shared/cv-upload-name.mjs";

test("fileWords strips accents and joins tokens", () => {
  assert.equal(fileWords("Ada Lovelace"), "Ada-Lovelace");
  assert.equal(fileWords("José María"), "Jose-Maria");
  assert.equal(fileWords("  "), "");
});

test("shortRole drops company and parentheticals", () => {
  assert.equal(shortRole("Backend Engineer @ Acme"), "Backend Engineer");
  assert.equal(shortRole("SWE (Remote) — Platform"), "SWE");
});

test("cvUploadName builds First-Last-Role-CV.pdf", () => {
  assert.equal(
    cvUploadName({ fullName: "Ada Lovelace", role: "Backend Engineer" }),
    "Ada-Lovelace-Backend-Engineer-CV.pdf",
  );
});

test("cvUploadName drops missing role and keeps extension", () => {
  assert.equal(cvUploadName({ fullName: "Ada Lovelace" }), "Ada-Lovelace-CV.pdf");
  assert.equal(
    cvUploadName({ fullName: "Ada Lovelace", role: "Designer", ext: ".docx" }),
    "Ada-Lovelace-Designer-CV.docx",
  );
});

test("cvUploadName handles accents and empty name", () => {
  assert.equal(
    cvUploadName({ fullName: "José García", role: "Ingénieur" }),
    "Jose-Garcia-Ingenieur-CV.pdf",
  );
  assert.equal(cvUploadName({ role: "Engineer" }), "Engineer-CV.pdf");
  assert.equal(cvUploadName({}), "CV.pdf");
});
