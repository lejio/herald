/**
 * Apply sessions for Project X.
 *
 * Opens a job's application URL in an anonymous Obscura CDP page, finds the
 * application form, and lets the UI fill it field by field. Nothing is ever
 * submitted without an explicit `confirm: true` from the caller.
 *
 * Rendering: screenshots (`Page.captureScreenshot`) need a render-enabled
 * Obscura build. Without one the session still works in "fields" mode — the
 * panel shows the extracted fields as a native form and values are applied
 * through DOM/keyboard events. `capabilities.screenshot` tells the UI which.
 */

import { randomUUID } from "node:crypto";
import {
  startSession as defaultStartSession,
  stopSession as defaultStopSession,
  getSession as defaultGetSession,
  openPage as defaultOpenPage,
} from "./obscura-browser.mjs";
import { getProfile as defaultGetProfile } from "./profile.mjs";
import { launchVisiblePage as defaultLaunchVisible } from "./visible-browser.mjs";

export const APPLY_IDLE_MS = 10 * 60 * 1000;
const NAVIGATE_TIMEOUT_MS = 20_000;
const FIELD_POLL_MS = 500;
const FIELD_MAX_POLLS = 10;
const MAX_FIELDS = 80;
const MAX_TEXT_LEN = 20_000;
const SUBMIT_SETTLE_MS = 1500;

import {
  ApplyError,
  scanApplicationForm,
  findApplyEntry,
  readSubmitOutcome,
  assertHttpUrl,
  matchProfileValue,
  classifySubmitOutcome,
} from "../shared/apply-core.mjs";

// Re-exported so existing importers (server, tests) keep working.
export {
  ApplyError,
  scanApplicationForm,
  findApplyEntry,
  readSubmitOutcome,
  assertHttpUrl,
  matchProfileValue,
  classifySubmitOutcome,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Manager
// ---------------------------------------------------------------------------

/**
 * @typedef {object} ApplyDeps
 * @property {Function} [startSession]
 * @property {Function} [stopSession]
 * @property {Function} [getSession]
 * @property {Function} [openPage]
 * @property {Function} [launchVisible]
 * @property {() => Record<string,string>} [getProfile]
 * @property {number} [idleMs]
 * @property {(ms:number)=>Promise<void>} [sleep]
 */

/** @param {ApplyDeps} [deps] */
export function createApplyManager(deps = {}) {
  const d = {
    startSession: defaultStartSession,
    stopSession: defaultStopSession,
    getSession: defaultGetSession,
    openPage: defaultOpenPage,
    launchVisible: defaultLaunchVisible,
    getProfile: defaultGetProfile,
    idleMs: APPLY_IDLE_MS,
    sleep,
    ...deps,
  };

  /** @type {Map<string, any>} */
  const sessions = new Map();

  function get(id) {
    const s = sessions.get(id);
    if (!s) throw new ApplyError("Apply session not found or expired", 404, "APPLY_GONE");
    return s;
  }

  function touch(s) {
    s.lastActivity = Date.now();
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      void close(s.id).catch(() => {});
    }, d.idleMs);
    s.timer.unref?.();
  }

  /** Serialize page operations per session. */
  function enqueue(s, fn) {
    const run = s.chain.then(() => fn());
    s.chain = run.catch(() => {});
    return run;
  }

  function publicState(s) {
    return {
      id: s.id,
      jobId: s.jobId,
      url: s.url,
      pageUrl: s.pageUrl,
      title: s.title,
      status: s.status,
      message: s.message || null,
      fields: s.fields,
      submitLabel: s.submitLabel,
      viewport: s.viewport,
      capabilities: { screenshot: s.screenshot },
      visible: s.engine === "chrome",
      notice: s.notice || null,
      submitResult: s.submitResult || null,
    };
  }

  async function rescan(s) {
    const scan = await s.page.evaluate(scanApplicationForm, MAX_FIELDS);
    s.fields = scan.fields;
    s.submitLabel = scan.submit;
    s.title = scan.title;
    s.pageUrl = scan.url;
    s.viewport = scan.viewport;
    return scan;
  }

  const fillable = (fields) => fields.filter((f) => f.kind !== "file" && f.kind !== "password");

  async function waitForForm(s) {
    for (let i = 0; i < FIELD_MAX_POLLS; i++) {
      try {
        await rescan(s);
      } catch {
        /* page navigating */
      }
      if (fillable(s.fields).length >= 2) return true;
      await d.sleep(FIELD_POLL_MS);
    }
    return fillable(s.fields).length >= 1;
  }

  async function probeScreenshot(s) {
    try {
      await s.page.screenshot({ type: "jpeg", quality: 40, encoding: "base64" });
      s.screenshot = true;
    } catch {
      s.screenshot = false;
    }
  }

  async function gotoUrl(s, url) {
    await s.page.goto(url, { waitUntil: "domcontentloaded", timeout: NAVIGATE_TIMEOUT_MS });
  }

  async function reachForm(s) {
    try {
      await gotoUrl(s, s.url);
    } catch (err) {
      s.status = "error";
      s.message = `Couldn't open the application page: ${err?.message || err}`;
      return;
    }
    if (await waitForForm(s)) return;

    // No form yet: follow an embedded ATS frame or an Apply control.
    let entry = { frameSrc: null, href: null, hasControl: false };
    try {
      entry = await s.page.evaluate(findApplyEntry);
    } catch {
      /* ignore */
    }
    try {
      if (entry.frameSrc && /^https?:/i.test(entry.frameSrc)) {
        await gotoUrl(s, entry.frameSrc);
      } else if (entry.href && /^https?:/i.test(entry.href)) {
        await gotoUrl(s, entry.href);
      } else if (entry.hasControl) {
        await s.page.evaluate(() => document.querySelector("[data-px-apply]")?.click());
      }
    } catch {
      /* fall through to the scan below */
    }
    if (await waitForForm(s)) return;

    s.status = "no_form";
    s.message =
      "Couldn't find the application form automatically. Open the original posting to apply.";
  }

  let startLock = Promise.resolve();

  /**
   * Start (or replace) the apply session for a job. Starts are serialized so a
   * quick re-open (or a double mount in dev) replaces rather than collides.
   * `visible` opens a real browser window (placed per `placement`); it falls
   * back to the hidden Obscura page when no browser can be launched.
   * @param {{ jobId?: number, url: string, visible?: boolean, placement?: object | null }} p
   */
  function start(p) {
    const run = startLock.then(() => doStart(p));
    startLock = run.catch(() => {});
    return run;
  }

  /** Open the hidden Obscura page (shared single CDP session). */
  async function openHidden() {
    if (d.getSession()) {
      throw new ApplyError(
        "The browser is busy (a verification may be running). Try again in a moment.",
        409,
        "APPLY_BUSY",
      );
    }
    try {
      await d.startSession({ stealth: true });
    } catch (err) {
      if (/already running/i.test(err?.message || "")) {
        throw new ApplyError("The browser is busy. Try again in a moment.", 409, "APPLY_BUSY");
      }
      throw new ApplyError(err?.message || String(err), 500, "APPLY_START_FAILED");
    }
    try {
      const handle = await d.openPage();
      return { ...handle, engine: "obscura" };
    } catch (err) {
      await d.stopSession().catch(() => {});
      throw new ApplyError(err?.message || String(err), 500, "APPLY_START_FAILED");
    }
  }

  async function doStart({ jobId, url, visible = false, placement = null }) {
    const safeUrl = assertHttpUrl(url);
    // One apply session at a time: the user moved to another job.
    for (const id of [...sessions.keys()]) await close(id);

    let handle = null;
    let notice = null;
    if (visible) {
      try {
        handle = { ...(await d.launchVisible({ placement })), engine: "chrome" };
      } catch (err) {
        notice = `${err?.message || err} Using the hidden browser instead.`;
      }
    }
    if (!handle) handle = await openHidden();

    const s = {
      id: randomUUID(),
      jobId: jobId ?? null,
      url: safeUrl,
      pageUrl: safeUrl,
      title: "",
      engine: handle.engine,
      notice,
      page: handle.page,
      closePage: handle.close,
      status: "loading",
      message: null,
      fields: [],
      submitLabel: null,
      viewport: { w: 1280, h: 720 },
      screenshot: false,
      submitResult: null,
      chain: Promise.resolve(),
      lastActivity: Date.now(),
      timer: null,
    };
    sessions.set(s.id, s);
    touch(s);
    // The user closing the visible window ends the session.
    handle.onClosed?.(() => {
      void close(s.id).catch(() => {});
    });

    try {
      await enqueue(s, async () => {
        await reachForm(s);
        if (s.status === "loading") s.status = "ready";
        if (s.engine === "chrome") {
          // The real window is the view; no screenshot preview needed.
          s.screenshot = false;
          try {
            await s.page.bringToFront();
          } catch {
            /* best effort */
          }
        } else {
          await probeScreenshot(s);
        }
      });
    } catch (err) {
      await close(s.id);
      throw new ApplyError(err?.message || String(err), 500, "APPLY_START_FAILED");
    }
    return publicState(s);
  }

  function state(id) {
    return publicState(get(id));
  }

  /** Sync read for the stream loop; re-scans only when asked. */
  async function refresh(id) {
    const s = get(id);
    return enqueue(s, async () => {
      try {
        await rescan(s);
      } catch {
        /* keep last known fields */
      }
      return publicState(s);
    });
  }

  /** @returns {Promise<{ frame: string, width: number, height: number } | null>} */
  async function frame(id) {
    const s = get(id);
    if (!s.screenshot) return null;
    return enqueue(s, async () => {
      try {
        const frame = await s.page.screenshot({ type: "jpeg", quality: 60, encoding: "base64" });
        return { frame: String(frame), width: s.viewport.w, height: s.viewport.h };
      } catch {
        return null;
      }
    });
  }

  function fieldAt(s, index) {
    const f = s.fields.find((x) => x.index === Number(index));
    if (!f) throw new ApplyError("Unknown field", 400);
    return f;
  }

  const sel = (index) => `[data-px-field="${Number(index)}"]`;

  async function applyValue(s, f, value) {
    const page = s.page;
    const selector = sel(f.index);
    switch (f.kind) {
      case "file":
      case "password":
        throw new ApplyError(
          f.kind === "file"
            ? "File uploads aren't supported here. Open the original posting to attach files."
            : "Password fields can't be filled here.",
          400,
        );
      case "select": {
        const want = String(value ?? "");
        if (!f.options?.some((o) => o.value === want)) {
          throw new ApplyError("That option isn't available", 400);
        }
        await page.select(selector, want);
        return;
      }
      case "checkbox": {
        const want = value === true || value === "true";
        await page.evaluate(
          (q, w) => {
            const el = document.querySelector(q);
            if (el && Boolean(el.checked) !== w) el.click();
          },
          selector,
          want,
        );
        return;
      }
      case "radio": {
        const want = String(value ?? "");
        if (!f.options?.some((o) => o.value === want)) {
          throw new ApplyError("That option isn't available", 400);
        }
        await page.evaluate(
          (q, w) => {
            const el = Array.from(document.querySelectorAll(q)).find((n) => n.value === w);
            if (el && !el.checked) el.click();
          },
          selector,
          want,
        );
        return;
      }
      case "date":
      case "month":
      case "time": {
        await page.evaluate(
          (q, v) => {
            const el = document.querySelector(q);
            if (!el) return;
            el.value = v;
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          },
          selector,
          String(value ?? ""),
        );
        return;
      }
      default: {
        const text = String(value ?? "").slice(0, MAX_TEXT_LEN);
        await page.evaluate((q) => {
          const el = document.querySelector(q);
          if (!el) return;
          el.focus();
          el.value = "";
          el.dispatchEvent(new Event("input", { bubbles: true }));
        }, selector);
        if (text) {
          try {
            await page.keyboard.sendCharacter(text);
          } catch {
            await page.type(selector, text);
          }
        }
        await page.evaluate((q) => {
          const el = document.querySelector(q);
          if (el) el.dispatchEvent(new Event("change", { bubbles: true }));
        }, selector);
      }
    }
  }

  async function setField(id, index, value) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      const f = fieldAt(s, index);
      await applyValue(s, f, value);
      await rescan(s);
      return publicState(s);
    });
  }

  async function focusField(id, index) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      fieldAt(s, index);
      await s.page.evaluate((q) => {
        const el = document.querySelector(q);
        if (!el) return;
        el.scrollIntoView({ block: "center" });
        el.focus();
      }, sel(index));
      await rescan(s);
      return publicState(s);
    });
  }

  /** Raw input forwarded from the live preview. */
  async function input(id, ev) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      const p = s.page;
      switch (ev?.type) {
        case "click": {
          const x = Number(ev.x);
          const y = Number(ev.y);
          if (!Number.isFinite(x) || !Number.isFinite(y)) throw new ApplyError("Bad coordinates", 400);
          await p.mouse.click(x, y);
          break;
        }
        case "type":
          if (typeof ev.text !== "string" || !ev.text) throw new ApplyError("Nothing to type", 400);
          await p.keyboard.type(ev.text.slice(0, MAX_TEXT_LEN));
          break;
        case "key":
          if (typeof ev.key !== "string" || ev.key.length > 20) throw new ApplyError("Bad key", 400);
          await p.keyboard.press(ev.key);
          break;
        case "scroll": {
          const dy = Number(ev.dy);
          if (!Number.isFinite(dy)) throw new ApplyError("Bad scroll", 400);
          await p.evaluate((n) => window.scrollBy(0, n), Math.max(-2000, Math.min(2000, dy)));
          break;
        }
        default:
          throw new ApplyError("Unknown input type", 400);
      }
      await rescan(s);
      return publicState(s);
    });
  }

  /** Fill empty text-like fields from the saved profile. Never overwrites. */
  async function fillFromProfile(id) {
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      const profile = d.getProfile();
      let filled = 0;
      for (const f of s.fields) {
        if (f.value) continue;
        const v = matchProfileValue(f, profile);
        if (!v) continue;
        await applyValue(s, f, v);
        filled += 1;
      }
      await rescan(s);
      return { ...publicState(s), filled };
    });
  }

  /**
   * Click the submit control. Requires `confirm === true`.
   * @param {string} id
   * @param {{ confirm?: boolean, force?: boolean }} opts
   */
  async function submit(id, { confirm, force } = {}) {
    if (confirm !== true) {
      throw new ApplyError("Submitting requires explicit confirmation", 400, "CONFIRM_REQUIRED");
    }
    const s = get(id);
    touch(s);
    return enqueue(s, async () => {
      await rescan(s);
      if (!s.submitLabel) {
        throw new ApplyError("Couldn't find a submit button on this page", 400, "NO_SUBMIT");
      }
      const missing = s.fields
        .filter((f) => f.required && (f.kind === "checkbox" ? !f.value : !f.value))
        .map((f) => f.label || f.name || "field");
      if (missing.length && !force) {
        s.submitResult = {
          outcome: "blocked",
          message: `Fill the required fields first: ${missing.slice(0, 6).join(", ")}`,
          missing,
        };
        return publicState(s);
      }
      const before = s.pageUrl;
      await s.page.evaluate(() => document.querySelector("[data-px-submit]")?.click());
      await d.sleep(SUBMIT_SETTLE_MS);
      let outcome;
      try {
        outcome = await s.page.evaluate(readSubmitOutcome);
      } catch {
        outcome = { url: before, text: "", invalid: [] };
      }
      s.submitResult = classifySubmitOutcome({ before, outcome });
      if (s.submitResult.outcome === "submitted") s.status = "submitted";
      try {
        await rescan(s);
      } catch {
        /* page navigated away */
      }
      return publicState(s);
    });
  }

  async function close(id) {
    const s = sessions.get(id);
    if (!s) return false;
    sessions.delete(id);
    clearTimeout(s.timer);
    try {
      await s.chain;
    } catch {
      /* ignore */
    }
    await s.closePage?.().catch(() => {});
    if (
      s.engine === "obscura" &&
      ![...sessions.values()].some((x) => x.engine === "obscura")
    ) {
      await d.stopSession().catch(() => {});
    }
    return true;
  }

  async function closeAll() {
    for (const id of [...sessions.keys()]) await close(id);
  }

  return {
    start,
    state,
    refresh,
    frame,
    setField,
    focusField,
    input,
    fillFromProfile,
    submit,
    close,
    closeAll,
    hasActive: () => sessions.size > 0,
    /** True while an apply session holds the shared hidden Obscura browser. */
    hasActiveObscura: () => [...sessions.values()].some((x) => x.engine === "obscura"),
    _sessions: sessions,
  };
}

export const applyManager = createApplyManager();

/** Used by Verify: only the hidden Obscura browser is shared with it. */
export function hasActiveApplySession() {
  return applyManager.hasActiveObscura();
}
