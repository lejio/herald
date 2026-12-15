import { getFreehireApiKey } from "./freehire-settings.mjs";

export const FREEHIRE_BASE_URL = "https://freehire.me/api/v1";
export const FREEHIRE_USER_AGENT = "herald/freehire/0.1.0 (+https://github.com/local/herald)";

export class FreehireApiError extends Error {
  /**
   * @param {string} message
   * @param {{ status?: number, body?: unknown }} [extra]
   */
  constructor(message, extra = {}) {
    super(message);
    this.name = "FreehireApiError";
    this.status = extra.status ?? 0;
    this.body = extra.body;
  }
}

/**
 * @param {Record<string, string | number | boolean | null | undefined>} [params]
 */
export function buildQuery(params = {}) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === "" || value === false) continue;
    q.set(key, String(value));
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

/**
 * @param {object} opts
 * @param {string} opts.path
 * @param {string} [opts.method]
 * @param {unknown} [opts.body]
 * @param {string} [opts.apiKey]
 * @param {Record<string, string | number | boolean | null | undefined>} [opts.query]
 * @param {typeof fetch} [opts.fetchImpl]
 * @param {number} [opts.maxRetries]
 * @param {AbortSignal} [opts.signal]
 */
export async function freehireRequest(opts) {
  const {
    path,
    method = "GET",
    body,
    apiKey = getFreehireApiKey(),
    query,
    fetchImpl = globalThis.fetch,
    maxRetries = 2,
    signal,
  } = opts;

  if (typeof fetchImpl !== "function") {
    throw new FreehireApiError("fetch is not available");
  }

  const url = `${FREEHIRE_BASE_URL}${path.startsWith("/") ? path : `/${path}`}${buildQuery(query)}`;
  /** @type {Record<string, string>} */
  const headers = {
    Accept: "application/json",
    "User-Agent": FREEHIRE_USER_AGENT,
  };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let attempt = 0;
  while (true) {
    const res = await fetchImpl(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });

    const text = await res.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { error: text.slice(0, 500) };
      }
    }

    if (res.status === 429 && attempt < maxRetries) {
      attempt += 1;
      const retryAfter = Number(res.headers.get("Retry-After") || "1");
      const waitMs = Math.min(
        30_000,
        Math.max(500, (Number.isFinite(retryAfter) ? retryAfter : 1) * 1000),
      );
      await sleep(waitMs, signal);
      continue;
    }

    if (!res.ok) {
      const msg =
        (parsed && typeof parsed === "object" && parsed.error
          ? String(parsed.error)
          : null) ||
        `freehire ${res.status}`;
      throw new FreehireApiError(msg, { status: res.status, body: parsed });
    }

    return {
      data: parsed && typeof parsed === "object" ? parsed.data : parsed,
      meta: parsed && typeof parsed === "object" ? parsed.meta : undefined,
      status: res.status,
      headers: res.headers,
    };
  }
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      return;
    }
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      },
      { once: true },
    );
  });
}

/** @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts] */
export async function freehireAuthMe(opts = {}) {
  const key = opts.apiKey ?? getFreehireApiKey();
  if (!key) throw new FreehireApiError("API key required", { status: 401 });
  const res = await freehireRequest({
    path: "/auth/me",
    apiKey: key,
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
  return res.data;
}

/**
 * @param {Record<string, string | number | boolean | null | undefined>} query
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireSearchJobs(query, opts = {}) {
  return freehireRequest({
    path: "/jobs/search",
    query,
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {string} slug
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireGetJob(slug, opts = {}) {
  return freehireRequest({
    path: `/jobs/${encodeURIComponent(slug)}`,
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {Record<string, string | number | boolean | null | undefined>} [query]
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireGetTracking(query = {}, opts = {}) {
  return freehireRequest({
    path: "/me/tracking",
    query,
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {string} slug
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireSaveJob(slug, opts = {}) {
  return freehireRequest({
    path: `/jobs/${encodeURIComponent(slug)}/save`,
    method: "POST",
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {string} slug
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireApplyJob(slug, opts = {}) {
  return freehireRequest({
    path: `/jobs/${encodeURIComponent(slug)}/apply`,
    method: "POST",
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {string} slug
 * @param {{ stage?: string | null, notes?: string | null }} patch
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireTrackJob(slug, patch, opts = {}) {
  /** @type {Record<string, string>} */
  const body = {};
  if (patch.stage != null) body.stage = String(patch.stage);
  if (patch.notes != null) body.notes = String(patch.notes);
  return freehireRequest({
    path: `/jobs/${encodeURIComponent(slug)}/track`,
    method: "PATCH",
    body,
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {string} slug
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireClearStage(slug, opts = {}) {
  return freehireRequest({
    path: `/jobs/${encodeURIComponent(slug)}/stage`,
    method: "DELETE",
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/** @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts] */
export async function freehireGetProfile(opts = {}) {
  return freehireRequest({
    path: "/me/profile",
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/** @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts] */
export async function freehireExportProfile(opts = {}) {
  return freehireRequest({
    path: "/me/profile/export",
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {unknown} payload
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireImportProfile(payload, opts = {}) {
  return freehireRequest({
    path: "/me/profile/import",
    method: "POST",
    body: payload,
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/** @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts] */
export async function freehireListCvs(opts = {}) {
  return freehireRequest({
    path: "/me/cvs",
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/** @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts] */
export async function freehireListCvBases(opts = {}) {
  return freehireRequest({
    path: "/me/cvs/bases",
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {string} id
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehireGetCv(id, opts = {}) {
  return freehireRequest({
    path: `/me/cvs/${encodeURIComponent(id)}`,
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}

/**
 * @param {string} id
 * @param {unknown} patch
 * @param {{ apiKey?: string, fetchImpl?: typeof fetch, signal?: AbortSignal }} [opts]
 */
export async function freehirePatchCv(id, patch, opts = {}) {
  return freehireRequest({
    path: `/me/cvs/${encodeURIComponent(id)}`,
    method: "PATCH",
    body: patch,
    apiKey: opts.apiKey ?? getFreehireApiKey(),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
}
