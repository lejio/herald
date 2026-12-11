/**
 * Project X Obscura liveness pass for reverse-ATS offers.
 *
 * Uses an anonymous Obscura CDP session (see obscura-browser.mjs) and
 * career-ops-ref classifyLiveness. Keeps active + uncertain; drops expired.
 */

import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { codeRoot } from "./paths.mjs";
import { startSession, stopSession, withPage } from "./obscura-browser.mjs";

const NAVIGATE_TIMEOUT_MS = 20_000;
const HYDRATION_POLL_MS = 250;
const HYDRATION_MAX_POLLS = 16;

/** Page-side helper: collect visible Apply-like control labels. */
function extractApplyControls() {
  const APPLY_RE =
    /\b(apply|submit application|start application|i.?m interested|i am interested)\b/i;
  const candidates = Array.from(
    document.querySelectorAll(
      'a, button, input[type="submit"], input[type="button"], [role="button"]',
    ),
  );
  return candidates
    .filter((el) => {
      if (el.closest("[aria-hidden='true']")) return false;
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return false;
      if (!el.getClientRects().length) return false;
      return true;
    })
    .map((el) =>
      [el.innerText, el.value, el.getAttribute("aria-label"), el.getAttribute("title")]
        .filter(Boolean)
        .join(" ")
        .trim(),
    )
    .filter((label) => label && APPLY_RE.test(label));
}

async function loadClassifyLiveness() {
  const href = pathToFileURL(join(codeRoot(), "liveness-core.mjs")).href;
  const mod = await import(href);
  return mod.classifyLiveness;
}

/**
 * @param {import('puppeteer-core').Page} page
 * @param {string} url
 * @param {{ expectedTitle?: string, classifyLiveness?: Function }} [opts]
 */
async function checkOfferLiveness(page, url, opts = {}) {
  const classifyLiveness =
    opts.classifyLiveness || (await loadClassifyLiveness());
  let status = 0;
  let finalUrl = url;
  try {
    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: NAVIGATE_TIMEOUT_MS,
    });
    status = response?.status?.() ?? 0;
    finalUrl = page.url();
  } catch (err) {
    return {
      result: "uncertain",
      reason: `navigation_error: ${err?.message || err}`,
    };
  }

  let bodyText = "";
  let applyControls = [];
  for (let i = 0; i < HYDRATION_MAX_POLLS; i++) {
    try {
      bodyText = await page.evaluate(() => document.body?.innerText ?? "");
      applyControls = await page.evaluate(extractApplyControls);
    } catch {
      break;
    }
    const verdict = classifyLiveness({
      status,
      requestedUrl: url,
      finalUrl,
      bodyText,
      applyControls,
      expectedTitle: opts.expectedTitle || "",
    });
    if (
      verdict.result === "active" ||
      verdict.result === "expired" ||
      (verdict.result === "uncertain" &&
        verdict.code !== "insufficient_content" &&
        verdict.code !== "no_apply_control")
    ) {
      return verdict;
    }
    await new Promise((r) => setTimeout(r, HYDRATION_POLL_MS));
  }

  return classifyLiveness({
    status,
    requestedUrl: url,
    finalUrl,
    bodyText,
    applyControls,
    expectedTitle: opts.expectedTitle || "",
  });
}

/**
 * Verify offers via Obscura CDP and return a verdict per offer (nothing is
 * dropped). Non-http(s) URLs (e.g. `local:`) are reported as `skipped`.
 *
 * @param {Array<{ url: string, company?: string, title?: string }>} offers
 * @param {{
 *   onLog?: (stream: 'stdout'|'stderr', line: string) => void,
 *   onStart?: (info: { offer: object }) => void,
 *   onProgress?: (info: { offer: object, verdict: { url: string, result: string, reason?: string } }) => void,
 *   signal?: AbortSignal,
 * }} [opts]
 * @returns {Promise<Array<{ url: string, result: 'active'|'expired'|'uncertain'|'skipped', reason?: string }>>}
 */
export async function verifyOffers(offers, opts = {}) {
  const list = Array.isArray(offers) ? offers.filter((o) => o?.url) : [];
  const log = (line) => opts.onLog?.("stderr", line);
  const results = new Array(list.length);
  const checkable = [];
  list.forEach((offer, i) => {
    if (/^https?:\/\//i.test(offer.url)) {
      checkable.push(i);
    } else {
      results[i] = {
        url: offer.url,
        result: "skipped",
        reason: "not an http(s) URL",
      };
      opts.onProgress?.({ offer, verdict: results[i] });
    }
  });
  if (!checkable.length) return results;

  const classifyLiveness = await loadClassifyLiveness();
  log(
    `[project-x] Verifying ${checkable.length} job(s) with Obscura CDP (anonymous/stealth)...`,
  );
  await startSession({ stealth: true, onLog: (line) => log(line) });
  try {
    for (let n = 0; n < checkable.length; n++) {
      if (opts.signal?.aborted) throw new Error("Verification aborted");
      const i = checkable[n];
      const offer = list[i];
      opts.onStart?.({ offer });
      let verdict;
      try {
        verdict = await withPage((page) =>
          checkOfferLiveness(page, offer.url, {
            expectedTitle: offer.title || "",
            classifyLiveness,
          }),
        );
      } catch (err) {
        verdict = {
          result: "uncertain",
          reason: `check_error: ${err?.message || err}`,
        };
      }
      results[i] = {
        url: offer.url,
        result: verdict.result,
        reason: verdict.reason || verdict.code || undefined,
      };
      opts.onProgress?.({ offer, verdict: results[i] });
      log(
        `  [${n + 1}/${checkable.length}] ${verdict.result} ${offer.company || "?"} | ${offer.title || "?"}`,
      );
    }
  } finally {
    await stopSession();
  }
  return results;
}

/**
 * Sequentially verify offers via Obscura CDP.
 * @param {Array<{ url: string, company?: string, title?: string }>} offers
 * @param {{
 *   onLog?: (stream: 'stdout'|'stderr', line: string) => void,
 *   signal?: AbortSignal,
 * }} [opts]
 */
export async function filterLiveOffers(offers, opts = {}) {
  const list = Array.isArray(offers) ? offers.filter((o) => o?.url) : [];
  if (!list.length) {
    return {
      live: [],
      checked: 0,
      passed: 0,
      failed: 0,
    };
  }

  const log = (line) => opts.onLog?.("stderr", line);
  const classifyLiveness = await loadClassifyLiveness();
  log(
    `[project-x] Verifying liveness of ${list.length} match(es) with Obscura CDP (anonymous/stealth)...`,
  );

  await startSession({
    stealth: true,
    onLog: (line) => log(line),
  });

  const live = [];
  let failed = 0;
  try {
    for (let i = 0; i < list.length; i++) {
      if (opts.signal?.aborted) {
        throw new Error("Liveness aborted");
      }
      const offer = list[i];
      const verdict = await withPage((page) =>
        checkOfferLiveness(page, offer.url, {
          expectedTitle: offer.title || "",
          classifyLiveness,
        }),
      );
      const keep = verdict.result !== "expired";
      const icon =
        verdict.result === "active"
          ? "ok"
          : verdict.result === "expired"
            ? "dead"
            : "uncertain";
      log(
        `  [${i + 1}/${list.length}] ${icon} ${verdict.result.padEnd(9)} ${offer.company || "?"} | ${offer.title || "?"}${
          verdict.result === "expired" && verdict.reason
            ? ` (${verdict.reason})`
            : ""
        }`,
      );
      if (keep) live.push(offer);
      else failed += 1;
    }
  } finally {
    await stopSession();
  }

  log(
    `[project-x] Obscura liveness: ${live.length}/${list.length} passed (${failed} expired)`,
  );
  return {
    live,
    checked: list.length,
    passed: live.length,
    failed,
  };
}
