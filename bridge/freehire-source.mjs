import {
  freehireSearchJobs,
  FreehireApiError,
} from "./freehire-client.mjs";
import { freehireJobToOffer } from "./freehire-map.mjs";
import { getFreehireSettings } from "./freehire-settings.mjs";
import { offerToInboxJob } from "./scan-offers.mjs";
import { ingestOfferToInbox, jobStatusCounts } from "./db.mjs";
import { ensureCompanyForName } from "./companies.mjs";

/**
 * Build search query from settings defaults + scan opts.
 * @param {Record<string, unknown>} [opts]
 */
export function buildFreehireSearchQuery(opts = {}) {
  const defaults = getFreehireSettings().searchDefaults;
  const q = opts.q != null ? String(opts.q) : defaults.q;
  const countries =
    opts.countries != null ? String(opts.countries) : defaults.countries;
  const workMode =
    opts.work_mode != null || opts.workMode != null
      ? String(opts.work_mode ?? opts.workMode)
      : defaults.work_mode;
  const seniority =
    opts.seniority != null ? String(opts.seniority) : defaults.seniority;
  const postedWithin =
    opts.posted_within_days != null || opts.since != null
      ? Number(opts.posted_within_days ?? opts.since)
      : defaults.posted_within_days;
  const limitRaw =
    opts.limit != null ? Number(opts.limit) : defaults.limit;
  const limit = Number.isFinite(limitRaw)
    ? Math.min(100, Math.max(1, Math.floor(limitRaw)))
    : 50;
  const offsetRaw = opts.offset != null ? Number(opts.offset) : 0;
  const offset = Number.isFinite(offsetRaw)
    ? Math.max(0, Math.floor(offsetRaw))
    : 0;

  /** @type {Record<string, string | number>} */
  const query = { limit, offset };
  if (q && String(q).trim()) query.q = String(q).trim();
  if (countries && String(countries).trim()) {
    query.countries = String(countries).trim();
  }
  if (workMode && String(workMode).trim()) {
    query.work_mode = String(workMode).trim();
  }
  if (seniority && String(seniority).trim()) {
    query.seniority = String(seniority).trim();
  }
  if (Number.isFinite(postedWithin) && postedWithin > 0) {
    query.posted_within_days = Math.floor(postedWithin);
  }
  return query;
}

/**
 * Run a freehire catalogue search and ingest offers.
 *
 * @param {{
 *   dryRun?: boolean,
 *   q?: string,
 *   countries?: string,
 *   work_mode?: string,
 *   workMode?: string,
 *   seniority?: string,
 *   posted_within_days?: number,
 *   since?: number,
 *   limit?: number,
 *   offset?: number,
 *   onLine?: (stream: 'stdout' | 'stderr', line: string) => void,
 *   onOffer?: (payload: { offer: object, counts?: object | null }) => void,
 *   signal?: AbortSignal,
 *   fetchImpl?: typeof fetch,
 * }} [opts]
 */
export async function runFreehireSource(opts = {}) {
  const settings = getFreehireSettings();
  if (!settings.capabilities.jobSource) {
    throw new FreehireApiError(
      "freehire job source is disabled in settings",
      { status: 403 },
    );
  }

  const query = buildFreehireSearchQuery(opts);
  const emit = (stream, line) => opts.onLine?.(stream, line);

  emit("stderr", `[freehire] Searching ${JSON.stringify(query)}`);

  const page = await freehireSearchJobs(query, {
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });

  const jobs = Array.isArray(page.data) ? page.data : [];
  const meta = page.meta || {};
  if (Array.isArray(meta.ignored_params) && meta.ignored_params.length) {
    emit(
      "stderr",
      `[freehire] ignored_params: ${JSON.stringify(meta.ignored_params)}`,
    );
  }
  if (meta.ignored_values && Object.keys(meta.ignored_values).length) {
    emit(
      "stderr",
      `[freehire] ignored_values: ${JSON.stringify(meta.ignored_values)}`,
    );
  }

  emit(
    "stderr",
    `[freehire] ${jobs.length} hit(s); meta.total=${meta.total ?? "?"}`,
  );

  let added = 0;
  let refreshed = 0;
  let counts = jobStatusCounts();
  const offers = [];

  for (const job of jobs) {
    if (opts.signal?.aborted) {
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    }
    const offer = freehireJobToOffer(job);
    if (!offer.url) {
      emit(
        "stderr",
        `[freehire] skip ${offer.freehireSlug || "?"} — no url/apply_url`,
      );
      continue;
    }

    // Live offer line for session/progress parsers.
    emit("stderr", JSON.stringify(offer));
    offers.push(offer);

    try {
      const ingested = opts.dryRun ? null : ingestOfferToInbox(offerToInboxJob(offer));
      if (ingested?.created) added += 1;
      else if (ingested) refreshed += 1;
      if (ingested?.counts) counts = ingested.counts;
      if (ingested) ensureCompanyForName(offer.company);
      opts.onOffer?.({
        offer: {
          company: offer.company,
          title: offer.title,
          url: offer.url,
          location: offer.location,
          postedAt: offer.postedAt,
          source: "freehire",
          inInbox: Boolean(ingested),
        },
        counts,
      });
    } catch (err) {
      emit(
        "stderr",
        `[freehire] ingest failed for ${offer.url}: ${err?.message || err}`,
      );
    }
  }

  const receipt = {
    source: "freehire",
    query,
    total: meta.total ?? jobs.length,
    postingsKept: offers.length,
    added: opts.dryRun ? 0 : added,
    refreshed: opts.dryRun ? 0 : refreshed,
    dryRun: Boolean(opts.dryRun),
    ignored_params: meta.ignored_params || undefined,
    ignored_values: meta.ignored_values || undefined,
    offers: opts.dryRun ? offers : undefined,
  };

  emit("stdout", JSON.stringify(receipt));
  return {
    exitCode: 0,
    stdout: JSON.stringify(receipt),
    stderr: "",
    receipt,
    scanType: "freehire",
  };
}
