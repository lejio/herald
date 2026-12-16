import {
  freehireAuthMe,
  freehireGetTracking,
  freehireSaveJob,
  freehireApplyJob,
  freehireTrackJob,
  freehireClearStage,
  freehireGetJob,
  freehireGetProfile,
  freehireExportProfile,
  freehireImportProfile,
  freehireListCvBases,
  freehireGetCv,
  FreehireApiError,
} from "./freehire-client.mjs";
import {
  freehireStageToHeraldStatus,
  heraldStatusToFreehireStage,
  freehireJobToOffer,
  freehireProfileToHerald,
  heraldProfileToFreehireImport,
  freehireCvToMaster,
  pipelineSyncPayload,
  syncHash,
  HERALD_PRE_APPLY,
} from "./freehire-map.mjs";
import {
  FREEHIRE_PROVIDER,
  getFreehireSettings,
  setFreehireLastSync,
  getFreehireApiKey,
} from "./freehire-settings.mjs";
import {
  findInboxJobByFreehireSlug,
  findInboxJobByUrl,
  getInboxJobById,
  ingestOfferToInbox,
  listInboxJobs,
  listSyncConflicts,
  insertSyncConflict,
  getSyncConflict,
  resolveSyncConflictRow,
  upsertSyncLink,
  getSyncLink,
  getSyncLinkByRemote,
  mergeJobExternalIds,
  setJobStatus,
  setJobNote,
} from "./db.mjs";
import { offerToInboxJob } from "./scan-offers.mjs";
import { ensureCompanyForName } from "./companies.mjs";
import { getProfile, setProfile } from "./profile.mjs";
import { masterRev, readMaster, seedMasterFromProfile, writeMaster } from "./cv-master.mjs";

/**
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch }} [opts]
 */
export async function testFreehireConnection(opts = {}) {
  const key = opts.apiKey ?? getFreehireApiKey();
  if (!key) throw new FreehireApiError("Paste a freehire API key first", { status: 401 });
  const me = await freehireAuthMe({ apiKey: key, fetchImpl: opts.fetchImpl });
  return { ok: true, me };
}

function emptySummary() {
  return {
    pulled: 0,
    pushed: 0,
    skipped: 0,
    created: 0,
    conflicts: 0,
    errors: /** @type {string[]} */ ([]),
    profile: null,
    cv: null,
  };
}

/**
 * Manual sync orchestrator.
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function runFreehireSync(opts = {}) {
  const settings = getFreehireSettings();
  if (!settings.enabled) {
    throw new FreehireApiError("freehire integration is disabled", { status: 403 });
  }
  if (!settings.apiKey) {
    throw new FreehireApiError("API key required for sync", { status: 401 });
  }

  const caps = settings.capabilities;
  const summary = emptySummary();
  const clientOpts = { fetchImpl: opts.fetchImpl, signal: opts.signal };

  if (caps.pullPipeline || caps.pushPipeline) {
    await syncPipeline(caps, summary, clientOpts);
  }
  if (caps.pullCv) {
    await syncCv(summary, clientOpts);
  }
  // Shared career facts must not be pushed as a profile edit while the user
  // is still resolving which CV version to keep.
  if ((caps.pullProfile || caps.pushProfile) && summary.cv !== "conflict") {
    await syncProfile(caps, summary, clientOpts);
  }

  setFreehireLastSync({
    ...summary,
    conflictCount: summary.conflicts,
  });

  return {
    summary,
    conflictCount: summary.conflicts,
    conflicts: listSyncConflicts({ provider: FREEHIRE_PROVIDER, status: "open" }),
  };
}

/**
 * @param {ReturnType<typeof getFreehireSettings>["capabilities"]} caps
 * @param {ReturnType<typeof emptySummary>} summary
 * @param {{ fetchImpl?: typeof fetch, signal?: AbortSignal }} clientOpts
 */
async function syncPipeline(caps, summary, clientOpts) {
  /** @type {any[]} */
  let remoteRows = [];
  try {
    remoteRows = await fetchAllTracking(clientOpts);
  } catch (err) {
    summary.errors.push(`pipeline pull: ${err?.message || err}`);
    return;
  }

  const remoteBySlug = new Map();
  for (const row of remoteRows) {
    const slug = extractTrackingSlug(row);
    if (!slug) continue;
    remoteBySlug.set(slug, row);
  }

  if (caps.pullPipeline) {
    for (const [slug, row] of remoteBySlug) {
      try {
        await pullOnePipelineJob(slug, row, summary, clientOpts);
      } catch (err) {
        summary.errors.push(`pull ${slug}: ${err?.message || err}`);
      }
    }
  }

  if (caps.pushPipeline) {
    const locals = listInboxJobs({ includeDone: true });
    for (const job of locals) {
      const slug =
        job.externalIds?.freehireSlug ||
        job.labels?.freehireSlug ||
        null;
      if (!slug) {
        summary.skipped += 1;
        continue;
      }
      try {
        await pushOnePipelineJob(job, slug, remoteBySlug.get(slug), summary, clientOpts);
      } catch (err) {
        summary.errors.push(`push ${slug}: ${err?.message || err}`);
      }
    }
  }
}

async function fetchAllTracking(clientOpts) {
  /** @type {any[]} */
  const all = [];
  let offset = 0;
  const limit = 100;
  for (let page = 0; page < 50; page += 1) {
    const res = await freehireGetTracking({ limit, offset }, clientOpts);
    const batch = Array.isArray(res.data) ? res.data : [];
    all.push(...batch);
    const total = Number(res.meta?.total);
    offset += batch.length;
    if (!batch.length) break;
    if (Number.isFinite(total) && offset >= total) break;
    if (batch.length < limit) break;
  }
  return all;
}

function extractTrackingSlug(row) {
  if (!row || typeof row !== "object") return "";
  return String(
    row.public_slug ||
      row.job_slug ||
      row.slug ||
      row.job?.public_slug ||
      "",
  ).trim();
}

function extractRemotePipeline(row) {
  const stage =
    row.stage ||
    row.application_stage ||
    row.application?.stage ||
    null;
  const notes =
    row.notes ??
    row.note ??
    row.application?.notes ??
    "";
  const saved = Boolean(row.saved ?? row.is_saved ?? true);
  const applied = Boolean(row.applied || stage === "applied" || row.applied_at);
  const status = freehireStageToHeraldStatus(stage, { saved, applied });
  return {
    status,
    note: notes == null ? "" : String(notes),
    stage: stage == null ? null : String(stage),
    updatedAt:
      row.updated_at ||
      row.stage_changed_at ||
      row.application?.updated_at ||
      null,
  };
}

async function ensureLocalJobForSlug(slug, row, summary, clientOpts) {
  let local =
    findInboxJobByFreehireSlug(slug) ||
    (() => {
      const link = getSyncLinkByRemote(FREEHIRE_PROVIDER, "job", slug);
      return link ? getInboxJobById(Number(link.local_id)) : null;
    })();

  if (local) return local;

  let job = row.job && typeof row.job === "object" ? row.job : null;
  if (!job?.public_slug) {
    try {
      const detail = await freehireGetJob(slug, clientOpts);
      job = detail.data;
    } catch {
      job = { public_slug: slug, title: row.title, company: row.company };
    }
  }
  const offer = freehireJobToOffer({ ...job, public_slug: slug });
  if (!offer.url) {
    throw new Error(`no url for ${slug}`);
  }
  const existingByUrl = findInboxJobByUrl(offer.url);
  if (existingByUrl) {
    mergeJobExternalIds(existingByUrl.id, { freehireSlug: slug });
    return getInboxJobById(existingByUrl.id);
  }
  const ingested = ingestOfferToInbox(offerToInboxJob(offer));
  if (!ingested?.job) throw new Error(`failed to create job for ${slug}`);
  ensureCompanyForName(offer.company);
  summary.created += 1;
  return ingested.job;
}

async function pullOnePipelineJob(slug, row, summary, clientOpts) {
  const remote = extractRemotePipeline(row);
  const local = await ensureLocalJobForSlug(slug, row, summary, clientOpts);
  const localPayload = pipelineSyncPayload(local);
  const remotePayload = pipelineSyncPayload(remote);
  const localHash = syncHash(localPayload);
  const remoteHash = syncHash(remotePayload);
  const link = getSyncLink(FREEHIRE_PROVIDER, "job", String(local.id));

  if (link && localHash === link.last_local_hash && remoteHash === link.last_remote_hash) {
    summary.skipped += 1;
    return;
  }

  const localChanged = !link || localHash !== link.last_local_hash;
  const remoteChanged = !link || remoteHash !== link.last_remote_hash;

  if (localChanged && remoteChanged && link) {
    insertSyncConflict({
      provider: FREEHIRE_PROVIDER,
      entityType: "job",
      localId: String(local.id),
      remoteId: slug,
      field: "pipeline",
      localValue: localPayload,
      remoteValue: remotePayload,
      localUpdatedAt: local.statusChangedAt || null,
      remoteUpdatedAt: remote.updatedAt,
    });
    summary.conflicts += 1;
    return;
  }

  if (remoteChanged || !link) {
    if (local.status !== remote.status) {
      await setJobStatus(local.id, remote.status, {
        note: remote.note,
        silent: true,
      });
    } else if (remote.note !== (local.note || "")) {
      await setJobNote(local.id, remote.note);
    }
    mergeJobExternalIds(local.id, { freehireSlug: slug });
    const after = getInboxJobById(local.id);
    upsertSyncLink({
      provider: FREEHIRE_PROVIDER,
      entityType: "job",
      localId: String(local.id),
      remoteId: slug,
      localHash: syncHash(pipelineSyncPayload(after || local)),
      remoteHash,
    });
    summary.pulled += 1;
    return;
  }

  summary.skipped += 1;
}

async function pushOnePipelineJob(job, slug, remoteRow, summary, clientOpts) {
  const localPayload = pipelineSyncPayload(job);
  const localHash = syncHash(localPayload);
  const link = getSyncLink(FREEHIRE_PROVIDER, "job", String(job.id));
  const remote = remoteRow ? extractRemotePipeline(remoteRow) : null;
  const remotePayload = remote ? pipelineSyncPayload(remote) : null;
  const remoteHash = remotePayload ? syncHash(remotePayload) : null;

  const localChanged = !link || localHash !== link.last_local_hash;
  const remoteChanged =
    Boolean(link) && remoteHash != null && remoteHash !== link.last_remote_hash;

  if (localChanged && remoteChanged) {
    // Conflict already handled on pull path usually; still record if needed.
    const open = listSyncConflicts({ provider: FREEHIRE_PROVIDER }).find(
      (c) =>
        c.entityType === "job" &&
        c.localId === String(job.id) &&
        c.remoteId === slug &&
        c.status === "open",
    );
    if (!open) {
      insertSyncConflict({
        provider: FREEHIRE_PROVIDER,
        entityType: "job",
        localId: String(job.id),
        remoteId: slug,
        field: "pipeline",
        localValue: localPayload,
        remoteValue: remotePayload,
      });
      summary.conflicts += 1;
    } else {
      summary.skipped += 1;
    }
    return;
  }

  if (!localChanged && link) {
    summary.skipped += 1;
    return;
  }

  const pushedHash = await pushPipelineState(job, slug, clientOpts);
  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "job",
    localId: String(job.id),
    remoteId: slug,
    localHash,
    remoteHash: pushedHash,
  });
  summary.pushed += 1;
}

async function pushPipelineState(job, slug, clientOpts) {
  const stage = heraldStatusToFreehireStage(job.status);
  if (HERALD_PRE_APPLY.has(job.status)) {
    await freehireSaveJob(slug, clientOpts);
    await freehireClearStage(slug, clientOpts);
  } else {
    if (job.status !== "applied") await freehireSaveJob(slug, clientOpts);
    await freehireApplyJob(slug, clientOpts);
  }
  const note = job.note || "";
  await freehireTrackJob(slug, { stage, notes: note }, clientOpts);
  // Freehire represents all three pre-application statuses as saved with no stage.
  return syncHash(pipelineSyncPayload({ status: freehireStageToHeraldStatus(stage), note }));
}

async function syncProfile(caps, summary, clientOpts) {
  const local = getProfile();
  const localMapped = profileSyncSlice(local);
  const localHash = syncHash(localMapped);
  const link = getSyncLink(FREEHIRE_PROVIDER, "profile", "default");

  let remoteRaw = null;
  try {
    try {
      remoteRaw = (await freehireExportProfile(clientOpts)).data;
    } catch {
      remoteRaw = (await freehireGetProfile(clientOpts)).data;
    }
  } catch (err) {
    summary.errors.push(`profile: ${err?.message || err}`);
    summary.profile = "error";
    return;
  }

  const remoteMapped = freehireProfileToHerald(remoteRaw);
  const remoteHash = syncHash(remoteMapped);

  const localChanged = !link || localHash !== link.last_local_hash;
  const remoteChanged = !link || remoteHash !== link.last_remote_hash;

  if (localChanged && remoteChanged && link) {
    insertSyncConflict({
      provider: FREEHIRE_PROVIDER,
      entityType: "profile",
      localId: "default",
      remoteId: "me",
      field: "profile",
      localValue: localMapped,
      remoteValue: remoteMapped,
    });
    summary.conflicts += 1;
    summary.profile = "conflict";
    return;
  }

  if (Object.keys(remoteMapped).length && caps.pullProfile && (remoteChanged || !link) && !(localChanged && link)) {
    const after = await importProfileFacts(remoteMapped);
    upsertSyncLink({
      provider: FREEHIRE_PROVIDER,
      entityType: "profile",
      localId: "default",
      remoteId: "me",
      localHash: syncHash(profileSyncSlice(after)),
      remoteHash,
    });
    summary.pulled += 1;
    summary.profile = "pulled";
    return;
  }

  if (caps.pushProfile && localChanged) {
    try {
      await pushProfile(local, clientOpts);
      upsertSyncLink({
        provider: FREEHIRE_PROVIDER,
        entityType: "profile",
        localId: "default",
        remoteId: "me",
        localHash,
        remoteHash: localHash,
      });
      summary.pushed += 1;
      summary.profile = "pushed";
    } catch (err) {
      summary.errors.push(
        `profile push limited: ${err?.message || err}. Create/update profile fields in freehire UI if import is unavailable.`,
      );
      summary.profile = "push_failed";
    }
    return;
  }

  summary.skipped += 1;
  summary.profile = "skipped";
}

// Provider profile facts and CV facts share the same local master. Keep the
// other sync baseline current when an import changes their overlapping fields.
function rebaseLink(entityType, localId, localHash) {
  const link = getSyncLink(FREEHIRE_PROVIDER, entityType, localId);
  if (!link) return;
  upsertSyncLink({ provider: FREEHIRE_PROVIDER, entityType, localId, remoteId: link.remote_id, localHash, remoteHash: link.last_remote_hash });
}

async function importProfileFacts(patch) {
  const { master, exists } = await readMaster();
  if (!exists) return setProfile(patch);
  const link = getSyncLink(FREEHIRE_PROVIDER, "cv", "master");
  const wasClean = link?.last_local_hash === masterRev(master);
  if ("headline" in patch) master.headline = patch.headline;
  if ("bio" in patch) master.summary = patch.bio;
  if (patch.background?.skills) master.skills = [{ id: "freehire-skills", category: "Skills", items: patch.background.skills }];
  const after = await writeMaster(master);
  if (wasClean) rebaseLink("cv", "master", masterRev(after));
  return setProfile(patch);
}

function profileSyncSlice(profile) {
  return { headline: profile.headline, bio: profile.bio, background: { skills: profile.background.skills } };
}

async function pushProfile(profile, clientOpts) {
  const { data } = await freehireImportProfile(heraldProfileToFreehireImport(profile), clientOpts);
  if (!["about", "profile"].every((section) => data?.imported?.includes(section))
      || data.not_in_dictionary?.length) {
    throw new Error(`Freehire did not import all profile fields: ${JSON.stringify(data?.failed || data?.not_in_dictionary || [])}`);
  }
}

async function readBaseCv(preferredId, clientOpts) {
  const { data: bases } = await freehireListCvBases(clientOpts);
  if (!Array.isArray(bases)) throw new Error("Freehire returned an invalid base CV list.");
  if (!bases.length) return null;
  const base = bases.find((cv) => String(cv.id) === preferredId)
    ?? bases.find((cv) => cv.is_default)
    ?? bases[0];
  if (!base.id) throw new Error("The Freehire base CV has no ID.");
  const { data } = await freehireGetCv(base.id, clientOpts);
  const master = freehireCvToMaster(data);
  // A base document may omit facts supplied by the separate profile export.
  const fallback = seedMasterFromProfile(getProfile());
  if (!master.headline) master.headline = fallback.headline;
  if (!master.summary) master.summary = fallback.summary;
  if (!master.skills.length) master.skills = fallback.skills;
  return { id: String(base.id), master, rev: String(data.updated_at || syncHash(data.document ?? data.content)) };
}

async function syncCv(summary, clientOpts) {
  const { master } = await readMaster();
  const localHash = masterRev(master);
  const link = getSyncLink(FREEHIRE_PROVIDER, "cv", "master");

  let remote;
  try {
    remote = await readBaseCv(link?.remote_id, clientOpts);
  } catch (err) {
    summary.errors.push(`cv import: ${err?.message || err}`);
    summary.cv = "error";
    return;
  }
  if (!remote) {
    summary.cv = "no_remote_base";
    summary.errors.push("Create a base CV in Freehire before importing it.");
    return;
  }
  const { id: remoteId, master: remoteMaster, rev: remoteHash } = remote;
  const localChanged = !link || localHash !== link.last_local_hash;
  const remoteChanged = !link || remoteId !== link.remote_id || remoteHash !== link.last_remote_hash;

  if (localChanged && remoteChanged && link) {
    insertSyncConflict({
      provider: FREEHIRE_PROVIDER,
      entityType: "cv",
      localId: "master",
      remoteId,
      field: "cv",
      localValue: { rev: localHash, headline: master.headline, summary: master.summary },
      remoteValue: {
        rev: remoteHash,
        headline: remoteMaster.headline,
        summary: remoteMaster.summary,
      },
    });
    summary.conflicts += 1;
    summary.cv = "conflict";
    return;
  }

  if (remoteChanged) {
    const profileLink = getSyncLink(FREEHIRE_PROVIDER, "profile", "default");
    const profileWasClean = profileLink?.last_local_hash === syncHash(profileSyncSlice(getProfile()));
    const after = await writeMaster(remoteMaster);
    if (profileWasClean) rebaseLink("profile", "default", syncHash(profileSyncSlice(getProfile())));
    upsertSyncLink({
      provider: FREEHIRE_PROVIDER,
      entityType: "cv",
      localId: "master",
      remoteId,
      localHash: masterRev(after),
      remoteHash: String(remoteHash),
    });
    summary.pulled += 1;
    summary.cv = "pulled";
    return;
  }

  summary.skipped += 1;
  summary.cv = "skipped";
}

/**
 * @param {number|string} conflictId
 * @param {"local"|"remote"|"skip"} choice
 * @param {{ fetchImpl?: typeof fetch }} [opts]
 */
export async function resolveFreehireConflict(conflictId, choice, opts = {}) {
  const conflict = getSyncConflict(conflictId);
  if (!conflict) throw new FreehireApiError("Conflict not found", { status: 404 });
  if (conflict.status !== "open") {
    return { conflict, applied: false };
  }
  if (choice === "skip") {
    return {
      conflict: resolveSyncConflictRow(conflict.id, "skip"),
      applied: false,
    };
  }

  const clientOpts = { fetchImpl: opts.fetchImpl };

  if (conflict.entityType === "job") {
    await resolveJobConflict(conflict, choice, clientOpts);
  } else if (conflict.entityType === "profile") {
    await resolveProfileConflict(conflict, choice, clientOpts);
  } else if (conflict.entityType === "cv") {
    await resolveCvConflict(conflict, choice, clientOpts);
  } else {
    throw new FreehireApiError(`Unknown entity type: ${conflict.entityType}`);
  }

  return {
    conflict: resolveSyncConflictRow(conflict.id, choice),
    applied: true,
  };
}

async function resolveJobConflict(conflict, choice, clientOpts) {
  const jobId = Number(conflict.localId);
  const slug = conflict.remoteId;
  const payload =
    choice === "local" ? conflict.localValue : conflict.remoteValue;
  if (!payload || typeof payload !== "object") {
    throw new FreehireApiError("Conflict payload missing");
  }

  let remoteHash = syncHash(payload);
  if (choice === "remote") {
    if (payload.status) {
      await setJobStatus(jobId, payload.status, {
        note: payload.note || undefined,
        silent: true,
      });
    }
    if (payload.note != null) await setJobNote(jobId, payload.note);
  } else {
    // Push local to freehire
    const job = getInboxJobById(jobId);
    if (!job || !slug) throw new FreehireApiError("Local job missing");
    remoteHash = await pushPipelineState(job, slug, clientOpts);
  }

  const after = getInboxJobById(jobId);
  const hash = syncHash(pipelineSyncPayload(after || payload));
  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "job",
    localId: String(jobId),
    remoteId: slug,
    localHash: hash,
    remoteHash,
  });
}

async function resolveProfileConflict(conflict, choice, clientOpts) {
  const local = getProfile();
  let remoteHash;
  if (choice === "remote") {
    const { data } = await freehireExportProfile(clientOpts);
    const patch = freehireProfileToHerald(data);
    await importProfileFacts(patch);
    remoteHash = syncHash(patch);
  } else {
    await pushProfile(local, clientOpts);
    remoteHash = syncHash(profileSyncSlice(local));
  }
  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "profile",
    localId: "default",
    remoteId: "me",
    localHash: syncHash(profileSyncSlice(getProfile())),
    remoteHash,
  });
}

async function resolveCvConflict(conflict, choice, clientOpts) {
  const remote = await readBaseCv(conflict.remoteId, clientOpts);
  if (!remote || remote.id !== conflict.remoteId) {
    throw new FreehireApiError("This base CV is no longer available. Skip this conflict and sync again.", { status: 409 });
  }
  // Keeping the local copy acknowledges both versions without uploading it.
  const master = choice === "remote" ? await writeMaster(remote.master) : (await readMaster()).master;
  if (choice === "remote") rebaseLink("profile", "default", syncHash(profileSyncSlice(getProfile())));
  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "cv",
    localId: "master",
    remoteId: remote.id,
    localHash: masterRev(master),
    remoteHash: remote.rev,
  });
}

export function listFreehireConflicts() {
  return listSyncConflicts({ provider: FREEHIRE_PROVIDER, status: "open" });
}
