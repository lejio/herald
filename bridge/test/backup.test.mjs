import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, it } from "node:test";
import { createBackup, recoverInterruptedRestore, restoreBackup } from "../backup.mjs";
import { getDb, listInboxJobs, setJobStatus, upsertInboxJobs } from "../db.mjs";
import { getCompany, setCompanyBlacklist, upsertCompany } from "../companies.mjs";
import { getProfileState, setProfile } from "../profile.mjs";
import { readMaster, writeMaster } from "../cv-master.mjs";
import { readCv, registerCv } from "../cvs.mjs";
import { ensureDataLayout } from "../paths.mjs";
import { withTempDataRoot } from "./helpers.mjs";

describe("portable backup", () => {
  const cleanups = [];
  async function install() {
    const env = await withTempDataRoot();
    cleanups.push(env.cleanup);
    await ensureDataLayout();
    return env.dataRoot;
  }

  afterEach(async () => {
    while (cleanups.length) await cleanups.pop()();
  });

  it("restores job history, profile, blacklist, settings, and CV bytes on another install", async () => {
    const source = await install();
    setProfile({ firstName: "Ada", lastName: "Lovelace" });
    const company = upsertCompany({ name: "Blocked Company" });
    await setCompanyBlacklist(company.slug, true);
    upsertInboxJobs([{ url: "https://jobs.example.com/1", company: "Acme", role: "Engineer" }]);
    const job = listInboxJobs()[0];
    await setJobStatus(job.id, "applied", { note: "Interview scheduled" });
    const cv = await registerCv({
      name: "resume.txt", kind: "generated", tags: ["engineering"],
      base64: Buffer.from("Resume bytes").toString("base64"),
    });
    getDb().prepare("UPDATE inbox_jobs SET tailored_cv_id = ? WHERE id = ?").run(cv.id, job.id);
    const master = await writeMaster({ summary: "Master CV summary" });
    getDb().prepare("INSERT INTO settings VALUES (?, ?)").run("ai", JSON.stringify({
      model: "gpt-test", apiKey: "source-secret", baseUrl: "https://api.openai.com/v1",
    }));
    getDb().prepare("INSERT INTO ai_memory (kind, key, value, created_at, updated_at) VALUES (?, ?, ?, ?, ?)")
      .run("fact", "test", "Saved memory", "2026-12-01", "2026-12-01");
    await mkdir(join(source, "reports"));
    await writeFile(join(source, "reports", "fit.md"), "# Evaluation");
    await mkdir(join(source, "apply-browser-profile"));
    await writeFile(join(source, "apply-browser-profile", "Cookies"), "browser-secret");

    const backup = createBackup({ "px.theme": "dark", unrelated: "ignore" });
    const archive = await readFile(backup.path);
    assert.equal(archive.length, backup.bytes);
    assert.equal(archive.includes("source-secret"), false);
    assert.equal(archive.includes("browser-secret"), false);

    const target = await install();
    setProfile({ firstName: "Existing profile" });
    const oldCv = await registerCv({ name: "old.txt", base64: "b2xk" });
    const result = restoreBackup(backup.path, { "px.theme": "light" });

    assert.equal(getProfileState().profile.firstName, "Ada");
    assert.equal(getProfileState().onboardingCompleted, true);
    assert.equal(getCompany(company.slug).blacklisted, true);
    const restored = listInboxJobs({ status: "applied" })[0];
    assert.equal(restored.id, job.id);
    assert.equal(restored.tailoredCvId, cv.id);
    assert.equal(getDb().prepare("SELECT to_status FROM job_status_events").get().to_status, "applied");
    assert.equal((await readMaster()).master.updatedAt, master.updatedAt);
    assert.equal((await readMaster()).master.summary, master.summary);
    assert.deepEqual((await readCv(cv.id)).tags, ["engineering"]);
    assert.equal(Buffer.from((await readCv(cv.id)).base64, "base64").toString(), "Resume bytes");
    assert.equal(await readCv(oldCv.id), null);
    assert.equal(await readFile(join(target, "reports", "fit.md"), "utf8"), "# Evaluation");
    assert.equal(getDb().prepare("SELECT value FROM ai_memory").get().value, "Saved memory");
    assert.deepEqual(JSON.parse(getDb().prepare("SELECT value_json FROM settings WHERE key = 'ai'").get().value_json), {
      model: "gpt-test", baseUrl: "https://api.openai.com/v1",
    });
    assert.deepEqual(result.ui, { "px.theme": "dark" });
    assert.equal(existsSync(result.recoveryPath), true);
    assert.deepEqual(restoreBackup(result.recoveryPath).ui, { "px.theme": "light" });
    assert.equal(getProfileState().profile.firstName, "Existing profile");
    assert.equal((await readCv(oldCv.id)).label, "old");
  });

  it("rejects unsafe or incomplete backups before modifying existing data", async () => {
    const target = await install();
    setProfile({ firstName: "Existing" });
    const cv = await registerCv({ name: "old.txt", base64: "b2xk" });
    const { path } = createBackup();
    const backup = new DatabaseSync(path);
    backup.prepare("INSERT INTO backup_files VALUES (?, ?)").run("data/cvs/../../../escaped", Buffer.from("unsafe"));
    backup.close();

    assert.throws(() => restoreBackup(path), /invalid file entry/);
    const legacy = join(target, "legacy.json");
    await writeFile(legacy, JSON.stringify({ profile: { firstName: "Legacy" } }));
    assert.throws(() => restoreBackup(legacy), /valid Herald backup/);
    assert.equal(getProfileState().profile.firstName, "Existing");
    assert.equal((await readCv(cv.id)).label, "old");
    assert.equal(existsSync(join(target, ".herald-restore")), false);
  });

  it("recovers original files after an interrupted restore", async () => {
    const target = await install();
    const staged = join(target, ".herald-restore");
    await mkdir(join(staged, "previous", "data"), { recursive: true });
    await writeFile(join(staged, "previous", "data", "cv-master.json"), "original master");
    await writeFile(join(staged, "journal.json"), JSON.stringify({
      id: "uncommitted", paths: { "data/cv-master.json": true, "cv.md": false },
    }));
    await writeFile(join(target, "data", "cv-master.json"), "replacement master");
    await writeFile(join(target, "cv.md"), "new file");

    recoverInterruptedRestore();
    assert.equal(await readFile(join(target, "data", "cv-master.json"), "utf8"), "original master");
    assert.equal(existsSync(join(target, "cv.md")), false);
    assert.equal(existsSync(staged), false);
  });
});
