import {
  freehireSearchJobs,
  freehireViewJob,
  FreehireApiError,
} from "./freehire-client.mjs";
import { freehireJobToOffer } from "./freehire-map.mjs";
import { getFreehireApiKey, getFreehireSettings } from "./freehire-settings.mjs";
import { offerToInboxJob } from "./scan-offers.mjs";
import { ingestOfferToInbox, jobStatusCounts } from "./db.mjs";
import { ensureCompanyForName } from "./companies.mjs";

const FREEHIRE_SORTS = new Set([
  "created_at",
  "posted_at",
  "view_count",
  "salary_min",
  "salary_max",
]);

/**
 * @param {unknown} value
 */
function trimText(value) {
  return value == null ? "" : String(value).trim();
}

/**
 * @param {unknown} value
 */
function asFlag(value) {
  return value === true || value === "true" || value === 1 || value === "1";
}

/**
 * @param {Record<string, string | number | boolean>} query
 * @param {string} key
 * @param {unknown} value
 */
function setText(query, key, value) {
  const text = trimText(value);
  if (text) query[key] = text;
}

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

  /** @type {Record<string, string | number | boolean>} */
  const query = { limit, offset };
  setText(query, "q", q);
  setText(query, "q_fields", opts.q_fields ?? opts.qFields);
  setText(query, "category", opts.category);
  setText(query, "skills", opts.skills);
  setText(query, "countries", countries);
  setText(query, "regions", opts.regions);
  setText(query, "cities", opts.cities);
  setText(query, "work_mode", workMode);
  setText(query, "seniority", seniority);
  setText(query, "employment_type", opts.employment_type ?? opts.employmentType);
  const sort = trimText(opts.sort);
  if (FREEHIRE_SORTS.has(sort)) {
    query.sort = sort;
    const order = trimText(opts.order).toLowerCase();
    query.order = order === "asc" ? "asc" : "desc";
  }
  if (Number.isFinite(postedWithin) && postedWithin > 0) {
    query.posted_within_days = Math.floor(postedWithin);
  }
  if (asFlag(opts.hide_seen ?? opts.hideSeen)) query.hide_seen = true;
  // Salary bounds are applied after search. freehire's salary_min/salary_max
  // drop postings that state no pay, and those should stay in the results.
  return query;
}

const SALARY_PERIOD_TO_YEAR = {
  year: 1,
  month: 12,
  day: 260,
  hour: 2080,
};

/**
 * @param {unknown} value
 * @returns {number | null}
 */
function salaryAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * @param {Record<string, unknown>} [opts]
 * @returns {{ min: number | null, max: number | null, currency: string } | null}
 */
export function salaryFilterFromOpts(opts = {}) {
  const minRaw = Number(opts.salary_min ?? opts.salaryMin);
  const maxRaw = Number(opts.salary_max ?? opts.salaryMax);
  const min = Number.isFinite(minRaw) && minRaw > 0 ? Math.floor(minRaw) : null;
  const max = Number.isFinite(maxRaw) && maxRaw > 0 ? Math.floor(maxRaw) : null;
  if (min == null && max == null) return null;
  const currency = trimText(opts.salary_currency ?? opts.salaryCurrency).toUpperCase() || "USD";
  return { min, max, currency };
}

/**
 * @param {number} amount
 * @param {string} period
 */
function annualSalary(amount, period) {
  const factor = SALARY_PERIOD_TO_YEAR[period] ?? 1;
  return amount * factor;
}

/**
 * Jobs with no listed pay stay in. A listed range is kept when it fits the
 * requested bounds; hourly, daily, and monthly figures are compared yearly.
 *
 * @param {Record<string, any>} job
 * @param {{ min: number | null, max: number | null, currency: string } | null} filter
 */
export function jobMatchesSalaryFilter(job, filter) {
  if (!filter) return true;
  const enrichment =
    job?.enrichment && typeof job.enrichment === "object" ? job.enrichment : {};
  const nested = job?.salary && typeof job.salary === "object" ? job.salary : {};
  const min = salaryAmount(enrichment.salary_min ?? nested.min ?? job?.salary_min);
  const max = salaryAmount(enrichment.salary_max ?? nested.max ?? job?.salary_max);
  if (min == null && max == null) return true;

  const currency = trimText(
    enrichment.salary_currency ?? nested.currency ?? job?.salary_currency,
  ).toUpperCase();
  if (currency && currency !== filter.currency) return false;

  const period = trimText(
    enrichment.salary_period ?? nested.period ?? job?.salary_period,
  ).toLowerCase();
  const annualMin = min == null ? null : annualSalary(min, period);
  const annualMax = max == null ? null : annualSalary(max, period);

  if (filter.min != null) {
    if (annualMin != null && annualMin < filter.min) return false;
    if (annualMin == null && annualMax != null && annualMax < filter.min) return false;
  }
  if (filter.max != null) {
    if (annualMax != null && annualMax > filter.max) return false;
    if (annualMax == null && annualMin != null && annualMin > filter.max) return false;
  }
  return true;
}

/**
 * Run a freehire catalogue search and ingest offers.
 *
 * @param {{
 *   dryRun?: boolean,
 *   q?: string,
 *   q_fields?: string,
 *   category?: string,
 *   skills?: string,
 *   countries?: string,
 *   regions?: string,
 *   cities?: string,
 *   work_mode?: string,
 *   workMode?: string,
 *   seniority?: string,
 *   employment_type?: string,
 *   sort?: string,
 *   order?: string,
 *   posted_within_days?: number,
 *   since?: number,
 *   limit?: number,
 *   offset?: number,
 *   hide_seen?: boolean,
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
  const salaryFilter = salaryFilterFromOpts(opts);
  const emit = (stream, line) => opts.onLine?.(stream, line);
  const hideSeen = Boolean(query.hide_seen);
  const apiKey = getFreehireApiKey();
  const want = Number(query.limit) || 50;

  if (hideSeen && !apiKey) {
    emit(
      "stderr",
      "[freehire] hide_seen needs an API key; search will ignore it",
    );
  }

  if (salaryFilter) {
    emit(
      "stderr",
      `[freehire] salary ${salaryFilter.currency} ${salaryFilter.min ?? "0"}-${salaryFilter.max ?? "∞"}; jobs with no listed salary are kept`,
    );
  }

  const jobs = [];
  let meta = {};
  let salaryDropped = 0;
  let offset = Number(query.offset) || 0;
  const pageSize = salaryFilter ? 100 : want;

  while (jobs.length < want) {
    if (offset + pageSize > 10000) break;
    const pageQuery = { ...query, limit: pageSize, offset };
    emit("stderr", `[freehire] Searching ${JSON.stringify(pageQuery)}`);

    const page = await freehireSearchJobs(pageQuery, {
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });

    const hits = Array.isArray(page.data) ? page.data : [];
    meta = page.meta || {};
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
      `[freehire] ${hits.length} hit(s); meta.total=${meta.total ?? "?"}`,
    );

    for (const job of hits) {
      if (jobs.length >= want) break;
      if (!jobMatchesSalaryFilter(job, salaryFilter)) {
        salaryDropped += 1;
        continue;
      }
      jobs.push(job);
    }

    if (!salaryFilter || hits.length < pageSize) break;
    offset += hits.length;
  }

  if (salaryFilter) {
    emit(
      "stderr",
      `[freehire] kept ${jobs.length} job(s); dropped ${salaryDropped} outside the salary range`,
    );
  }

  let added = 0;
  let refreshed = 0;
  let viewed = 0;
  let counts = jobStatusCounts();
  const offers = [];
  const viewSlugs = [];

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
    if (offer.freehireSlug) viewSlugs.push(offer.freehireSlug);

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

  if (hideSeen && apiKey && !opts.dryRun) {
    for (const slug of viewSlugs) {
      if (opts.signal?.aborted) {
        throw Object.assign(new Error("aborted"), { name: "AbortError" });
      }
      try {
        await freehireViewJob(slug, {
          fetchImpl: opts.fetchImpl,
          signal: opts.signal,
        });
        viewed += 1;
      } catch (err) {
        emit(
          "stderr",
          `[freehire] mark viewed failed for ${slug}: ${err?.message || err}`,
        );
      }
    }
    emit("stderr", `[freehire] marked ${viewed} job(s) viewed`);
  }

  const receipt = {
    source: "freehire",
    query,
    total: meta.total ?? jobs.length,
    postingsKept: offers.length,
    salaryDropped: salaryFilter ? salaryDropped : undefined,
    salaryFilter: salaryFilter || undefined,
    added: opts.dryRun ? 0 : added,
    refreshed: opts.dryRun ? 0 : refreshed,
    viewed: opts.dryRun ? 0 : viewed,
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
