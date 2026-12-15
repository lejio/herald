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
  freehireListCvs,
  freehireListCvBases,
  freehireGetCv,
  freehirePatchCv,
  FreehireApiError,
} from "./freehire-client.mjs";
import {
  freehireStageToHeraldStatus,
  heraldStatusToFreehireStage,
  freehireJobToOffer,
  freehireProfileToHerald,
  heraldProfileToFreehireImport,
  freehireCvToMaster,
  masterToFreehireCvPatch,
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
import { masterRev, readMaster, writeMaster } from "./cv-master.mjs";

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
  if (caps.pullProfile || caps.pushProfile) {
    await syncProfile(caps, summary, clientOpts);
  }
  if (caps.pullCv || caps.pushCv) {
    await syncCv(caps, summary, clientOpts);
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
        note: remote.note || undefined,
        silent: true,
      });
    } else if (remote.note && remote.note !== (local.note || "")) {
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

  if (link && localHash === link.last_local_hash) {
    // Nothing new locally since last sync.
    if (!remoteHash || remoteHash === link.last_remote_hash) {
      summary.skipped += 1;
      return;
    }
  }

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

  // Ensure tracked on freehire.
  if (HERALD_PRE_APPLY.has(job.status)) {
    await freehireSaveJob(slug, clientOpts);
    await freehireClearStage(slug, clientOpts).catch(() => {});
  } else if (job.status === "applied") {
    await freehireApplyJob(slug, clientOpts);
  } else {
    await freehireSaveJob(slug, clientOpts).catch(() => {});
    await freehireApplyJob(slug, clientOpts).catch(() => {});
  }

  const stage = heraldStatusToFreehireStage(job.status);
  if (stage) {
    await freehireTrackJob(
      slug,
      { stage, notes: job.note || "" },
      clientOpts,
    );
  } else if (job.note) {
    await freehireTrackJob(slug, { notes: job.note }, clientOpts);
  }

  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "job",
    localId: String(job.id),
    remoteId: slug,
    localHash,
    remoteHash: localHash,
  });
  summary.pushed += 1;
}

async function syncProfile(caps, summary, clientOpts) {
  const local = getProfile();
  const localMapped = freehireProfileToHerald(local);
  const localHash = syncHash(profileSyncSlice(localMapped));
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
  const remoteHash = syncHash(profileSyncSlice(remoteMapped));

  const localChanged = !link || localHash !== link.last_local_hash;
  const remoteChanged = !link || remoteHash !== link.last_remote_hash;

  if (localChanged && remoteChanged && link) {
    insertSyncConflict({
      provider: FREEHIRE_PROVIDER,
      entityType: "profile",
      localId: "default",
      remoteId: "me",
      field: "profile",
      localValue: profileSyncSlice(localMapped),
      remoteValue: profileSyncSlice(remoteMapped),
    });
    summary.conflicts += 1;
    summary.profile = "conflict";
    return;
  }

  if (caps.pullProfile && (remoteChanged || !link) && !(localChanged && link)) {
    setProfile(profileSyncSlice(remoteMapped));
    const after = freehireProfileToHerald(getProfile());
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
      await freehireImportProfile(
        heraldProfileToFreehireImport(local),
        clientOpts,
      );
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

function profileSyncSlice(profile) {
  return {
    firstName: profile.firstName || "",
    lastName: profile.lastName || "",
    email: profile.email || "",
    phone: profile.phone || "",
    headline: profile.headline || "",
    location: profile.location || "",
    linkedin: profile.linkedin || "",
    github: profile.github || "",
    website: profile.website || "",
    bio: profile.bio || "",
    background: {
      skills: Array.isArray(profile.background?.skills)
        ? profile.background.skills
        : [],
    },
  };
}

async function syncCv(caps, summary, clientOpts) {
  const master = await readMaster();
  const localHash = masterRev(master) || syncHash(master);
  const link = getSyncLink(FREEHIRE_PROVIDER, "cv", "master");

  /** @type {any[]} */
  let cvs = [];
  try {
    const listed = await freehireListCvs(clientOpts);
    cvs = Array.isArray(listed.data) ? listed.data : [];
    if (!cvs.length) {
      const bases = await freehireListCvBases(clientOpts);
      cvs = Array.isArray(bases.data) ? bases.data : [];
    }
  } catch (err) {
    summary.errors.push(`cv list: ${err?.message || err}`);
    summary.cv = "error";
    return;
  }

  if (!cvs.length) {
    summary.cv = "no_remote_base";
    summary.errors.push(
      "No freehire base CV found. Create one in the freehire UI (session), then sync again.",
    );
    return;
  }

  const remoteId = String(
    link?.remote_id || cvs[0].id || cvs[0].cv_id || "",
  );
  if (!remoteId) {
    summary.cv = "no_remote_id";
    return;
  }

  let remoteCv;
  try {
    remoteCv = (await freehireGetCv(remoteId, clientOpts)).data;
  } catch (err) {
    summary.errors.push(`cv get: ${err?.message || err}`);
    summary.cv = "error";
    return;
  }

  const remoteMaster = freehireCvToMaster(remoteCv);
  const remoteHash =
    remoteCv?.updated_at ||
    remoteCv?.rev ||
    syncHash(remoteMaster);

  const localChanged = !link || localHash !== link.last_local_hash;
  const remoteChanged = !link || String(remoteHash) !== String(link.last_remote_hash);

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

  if (caps.pullCv && (remoteChanged || !link) && !(localChanged && link)) {
    await writeMaster(remoteMaster);
    const after = await readMaster();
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

  if (caps.pushCv && localChanged) {
    try {
      await freehirePatchCv(remoteId, masterToFreehireCvPatch(master), clientOpts);
      upsertSyncLink({
        provider: FREEHIRE_PROVIDER,
        entityType: "cv",
        localId: "master",
        remoteId,
        localHash,
        remoteHash: localHash,
      });
      summary.pushed += 1;
      summary.cv = "pushed";
    } catch (err) {
      summary.errors.push(
        `cv push limited: ${err?.message || err}. Full CV authoring may require the freehire website.`,
      );
      summary.cv = "push_failed";
    }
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
    if (HERALD_PRE_APPLY.has(job.status)) {
      await freehireSaveJob(slug, clientOpts);
      await freehireClearStage(slug, clientOpts).catch(() => {});
    } else {
      await freehireApplyJob(slug, clientOpts).catch(() =>
        freehireSaveJob(slug, clientOpts),
      );
    }
    const stage = heraldStatusToFreehireStage(job.status);
    await freehireTrackJob(
      slug,
      {
        ...(stage ? { stage } : {}),
        notes: job.note || "",
      },
      clientOpts,
    );
  }

  const after = getInboxJobById(jobId);
  const hash = syncHash(pipelineSyncPayload(after || payload));
  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "job",
    localId: String(jobId),
    remoteId: slug,
    localHash: hash,
    remoteHash: hash,
  });
}

async function resolveProfileConflict(conflict, choice, clientOpts) {
  if (choice === "remote") {
    setProfile(freehireProfileToHerald(conflict.remoteValue));
  } else {
    await freehireImportProfile(
      heraldProfileToFreehireImport(getProfile()),
      clientOpts,
    );
  }
  const after = freehireProfileToHerald(getProfile());
  const hash = syncHash(profileSyncSlice(after));
  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "profile",
    localId: "default",
    remoteId: "me",
    localHash: hash,
    remoteHash: hash,
  });
}

async function resolveCvConflict(conflict, choice, clientOpts) {
  const remoteId = conflict.remoteId;
  if (choice === "remote") {
    const remoteCv = (await freehireGetCv(remoteId, clientOpts)).data;
    await writeMaster(freehireCvToMaster(remoteCv));
  } else {
    const master = await readMaster();
    await freehirePatchCv(remoteId, masterToFreehireCvPatch(master), clientOpts);
  }
  const after = await readMaster();
  const hash = masterRev(after);
  upsertSyncLink({
    provider: FREEHIRE_PROVIDER,
    entityType: "cv",
    localId: "master",
    remoteId,
    localHash: hash,
    remoteHash: hash,
  });
}

export function listFreehireConflicts() {
  return listSyncConflicts({ provider: FREEHIRE_PROVIDER, status: "open" });
}
