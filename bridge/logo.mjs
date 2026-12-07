import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { codeRoot, dataRoot } from "./paths.mjs";

const PLACEHOLDER_MAX_BYTES = 220;
const DOMAIN_RE = /^[a-z0-9.-]{1,253}\.[a-z]{2,}$/i;
const COMPANY_KEY_VERSION = "px1";

/** Small curated brand → domain map (subset; guesses fill the rest). */
const CURATED = {
  anthropic: "anthropic.com",
  openai: "openai.com",
  google: "google.com",
  meta: "meta.com",
  apple: "apple.com",
  microsoft: "microsoft.com",
  amazon: "amazon.com",
  netflix: "netflix.com",
  stripe: "stripe.com",
  vercel: "vercel.com",
  notion: "notion.so",
  rippling: "rippling.com",
  cohere: "cohere.com",
  huggingface: "huggingface.co",
  databricks: "databricks.com",
  snowflake: "snowflake.com",
  nvidia: "nvidia.com",
  deepmind: "deepmind.com",
  scale: "scale.com",
  "scale ai": "scale.com",
};

function logoCacheDir() {
  return join(dataRoot(), ".logo-cache");
}

function curatedCompanyDomain(name) {
  const key = String(name || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/[,.]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!key) return null;
  if (CURATED[key]) return CURATED[key];
  const first = key.split(" ")[0];
  return CURATED[first] || null;
}

function normalizeTextKey(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/̇/gu, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}

function companyCacheKey(company) {
  const normalized = normalizeTextKey(company);
  if (!normalized) return null;
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 10);
  const prefix = [...normalized].slice(0, 40).join("");
  return `co_${COMPANY_KEY_VERSION}_${prefix}_${digest}`;
}

function foldStem(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");
}

function companyDomains(company) {
  const paren = String(company ?? "").match(/\(([A-Za-z0-9]{2,12})\)/)?.[1];
  const base = String(company ?? "")
    .replace(/\([^()]*\)/g, "")
    .trim();
  const compact = foldStem(base);
  const firstWord = foldStem(base.split(/\s+/)[0] ?? "");
  const stems = [...new Set([compact, paren?.toLowerCase(), firstWord].filter(
    (s) => !!s && s.length >= 2 && s.length <= 30,
  ))];
  const out = [];
  const curated = curatedCompanyDomain(base);
  if (curated) out.push(curated);
  for (const t of [".com", ".ai", ".io", ".co"]) {
    for (const s of stems) out.push(s + t);
  }
  return [...new Set(out)].slice(0, 5);
}

async function fetchFavicon(domain) {
  try {
    const res = await fetch(
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`,
      {
        headers: { Accept: "image/*" },
        signal: AbortSignal.timeout(3500),
        redirect: "follow",
      },
    );
    if (res.status === 404) return { kind: "miss" };
    if (!res.ok) return { kind: "unknown" };
    const bytes = await res.arrayBuffer();
    return bytes.byteLength > PLACEHOLDER_MAX_BYTES
      ? { kind: "hit", bytes }
      : { kind: "miss" };
  } catch {
    return { kind: "unknown" };
  }
}

async function resolveLogo(candidates) {
  let unknown = false;
  for (const domain of candidates) {
    const result = await fetchFavicon(domain);
    if (result.kind === "hit") return result;
    if (result.kind === "unknown") unknown = true;
  }
  return { kind: unknown ? "unknown" : "miss" };
}

async function cacheLogoResult(file, result) {
  if (result.kind === "unknown") return false;
  try {
    await mkdir(dirnameSafe(file), { recursive: true });
    await writeFile(
      file,
      result.kind === "hit" ? Buffer.from(result.bytes) : new Uint8Array(0),
    );
    return true;
  } catch {
    return false;
  }
}

function dirnameSafe(file) {
  const i = Math.max(file.lastIndexOf("/"), file.lastIndexOf("\\"));
  return i >= 0 ? file.slice(0, i) : ".";
}

/**
 * Resolve a logo for ?company= or ?domain=.
 * @returns {Promise<{ status: number, body?: Buffer, contentType?: string, message?: string }>}
 */
export async function handleLogoRequest({ company = "", domain = "" } = {}) {
  // Prefer career-ops-ref core modules when present (keeps behavior aligned).
  let resolve = resolveLogo;
  let cache = cacheLogoResult;
  let domainsFor = companyDomains;
  let keyFor = companyCacheKey;
  try {
    const core = join(codeRoot(), "web", "src", "lib", "core");
    const fetchMod = await import(pathToFileURL(join(core, "logo-fetch.mjs")).href);
    const domainsMod = await import(
      pathToFileURL(join(core, "company-domains.mjs")).href
    );
    const keyMod = await import(
      pathToFileURL(join(core, "logo-cache-key.mjs")).href
    );
    resolve = fetchMod.resolveLogo;
    cache = fetchMod.cacheLogoResult;
    domainsFor = (name) => domainsMod.companyDomains(name, curatedCompanyDomain);
    keyFor = keyMod.companyCacheKey;
  } catch {
    /* use local fallbacks */
  }

  let key;
  let candidates;
  const d = String(domain || "").trim().toLowerCase();
  const c = String(company || "").trim();

  if (d) {
    if (!DOMAIN_RE.test(d) || d.includes("..")) {
      return { status: 400, message: "bad domain" };
    }
    key = d.replace(/[^a-z0-9.-]/g, "_");
    candidates = [d];
  } else if (c) {
    const companyKey = keyFor(c);
    if (!companyKey) return { status: 400, message: "bad company" };
    key = companyKey;
    candidates = domainsFor(c);
    if (!candidates.length) return { status: 404, message: "no logo" };
  } else {
    return { status: 400, message: "need domain or company" };
  }

  const dir = logoCacheDir();
  await mkdir(dir, { recursive: true });
  const file = join(dir, `${key}.png`);

  try {
    const buf = await readFile(file);
    if (buf.byteLength > 0) {
      return { status: 200, body: buf, contentType: "image/png" };
    }
    return { status: 404, message: "no logo" };
  } catch {
    /* miss — resolve below */
  }

  const result = await resolve(candidates);
  await cache(file, result);
  if (result.kind !== "hit") return { status: 404, message: "no logo" };
  return {
    status: 200,
    body: Buffer.from(result.bytes),
    contentType: "image/png",
  };
}
