/**
 * Chrome-backed PDF rendering with the page-fit engine.
 *
 * The page is only a ruler: each candidate (level, hidden units) is rendered
 * to HTML, loaded, and its height read back. Once the engine settles, that
 * exact HTML is printed, and the page count of the finished PDF is checked
 * once more. If the print still spills over (a font rounding the measurement
 * missed), the safety margin is widened and the fit runs again.
 */

import { findBrowserBin } from "./visible-browser.mjs";
import { fitDocument } from "./cv-fit.mjs";
import { LEVELS, PAPER, renderCvHtml } from "./cv-render.mjs";

const IDLE_MS = 30_000;
const MAX_ATTEMPTS = 3;

/** @type {Promise<import("puppeteer-core").Browser> | null} */
let shared = null;
let idleTimer = null;

export class CvPdfError extends Error {
  /** @param {string} message @param {string} [code] @param {number} [status] */
  constructor(message, code = "CV_PDF", status = 500) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function launchBrowser(bin) {
  const puppeteer = (await import("puppeteer-core")).default;
  return puppeteer.launch({
    executablePath: bin,
    headless: true,
    // Same text metrics on every machine, so a fit measured here prints the same.
    args: ["--no-first-run", "--no-default-browser-check", "--font-render-hinting=none", "--disable-gpu"],
  });
}

function noBrowser() {
  return new CvPdfError(
    "Making a PDF needs Google Chrome (or another Chromium browser). Install one, or set PROJECT_X_BROWSER_BIN.",
    "NO_BROWSER",
    501,
  );
}

async function getBrowser(deps) {
  if (deps.browser) return deps.browser;
  if (deps.bin === null) throw noBrowser();
  if (!shared) {
    const bin = deps.bin !== undefined ? deps.bin : findBrowserBin();
    if (!bin) throw noBrowser();
    shared = launchBrowser(bin).catch((err) => {
      shared = null;
      throw new CvPdfError(`Couldn't start the browser used for PDFs: ${err?.message || err}`);
    });
  }
  return shared;
}

function scheduleIdleClose() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => void closeCvBrowser(), IDLE_MS);
  idleTimer.unref?.();
}

export async function closeCvBrowser() {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const p = shared;
  shared = null;
  if (p) await p.then((b) => b.close()).catch(() => {});
}

async function countPages(pdf) {
  const { getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  return doc.numPages;
}

/**
 * @param {ReturnType<typeof import("./cv-render.mjs").composeDoc>} doc
 * @param {{ maxPages: number }} opts 0 means no page limit
 * @param {{ browser?: any, bin?: string | null, countPages?: (pdf: Buffer) => Promise<number> }} [deps]
 */
export async function renderCvPdf(doc, { maxPages }, deps = {}) {
  const browser = await getBrowser(deps);
  const page = await browser.newPage();
  try {
    const paper = PAPER[doc.paper];
    await page.setViewport({ width: Math.round(paper.w * 96), height: Math.round(paper.h * 96) });
    await page.emulateMediaType("print");

    const measure = async ({ level, hidden }) => {
      await page.setContent(renderCvHtml(doc, { level, hidden }), { waitUntil: "load" });
      return page.evaluate(() => document.querySelector(".cv")?.getBoundingClientRect().height ?? 0);
    };

    let safety = 0.985;
    for (let attempt = 1; ; attempt++) {
      const fitted = await fitDocument({ doc, maxPages, measure, safety });
      await page.setContent(renderCvHtml(doc, { level: fitted.level, hidden: fitted.hidden }), { waitUntil: "load" });
      const pdf = Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true }));
      const pages = await (deps.countPages ?? countPages)(pdf);
      const over = maxPages > 0 && pages > maxPages;
      if (!over || attempt >= MAX_ATTEMPTS) {
        const L = LEVELS[fitted.level];
        return {
          pdf,
          report: {
            engine: "chrome",
            paper: doc.paper,
            maxPages,
            pages,
            // Honest: the PDF is what it is. `fits` is the budget verdict.
            fits: maxPages === 0 || pages <= maxPages,
            level: fitted.level,
            levels: LEVELS.length,
            fontPt: L.font,
            fill: Math.round(Math.min(fitted.fill, 1.5) * 100),
            dropped: fitted.dropped,
            attempts: attempt,
          },
        };
      }
      safety -= 0.02;
    }
  } finally {
    await page.close().catch(() => {});
    if (!deps.browser) scheduleIdleClose();
  }
}
