import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  findBrowserBin,
  launchVisiblePage,
  normalizePlacement,
  profileHasWindowState,
} from "../visible-browser.mjs";

test("normalizePlacement validates and clamps the rectangle", () => {
  assert.deepEqual(normalizePlacement({ x: 1380.4, y: 80, width: 1000, height: 840 }), {
    x: 1380,
    y: 80,
    width: 1000,
    height: 840,
  });
  assert.deepEqual(normalizePlacement({ x: 0, y: 0, width: 10, height: 99999 }), {
    x: 0,
    y: 0,
    width: 480,
    height: 3000,
  });
  for (const bad of [null, undefined, "x", {}, { x: "1", y: 0, width: 600, height: 600 }, { x: NaN, y: 0, width: 600, height: 600 }]) {
    assert.equal(normalizePlacement(bad), null);
  }
});

test("findBrowserBin honours PROJECT_X_BROWSER_BIN and checks it exists", () => {
  assert.equal(
    findBrowserBin({ PROJECT_X_BROWSER_BIN: "/opt/b/chrome" }, (p) => p === "/opt/b/chrome"),
    "/opt/b/chrome",
  );
  assert.equal(findBrowserBin({ PROJECT_X_BROWSER_BIN: "/nope" }, () => false), null);
  assert.equal(
    findBrowserBin({}, (p) => p === "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  );
});

function fakeBrowser() {
  const handlers = {};
  const pageHandlers = {};
  const page = { on: (e, cb) => (pageHandlers[e] = cb) };
  return {
    handlers,
    pageHandlers,
    closed: 0,
    browser: {
      pages: async () => [page],
      newPage: async () => page,
      on: (e, cb) => (handlers[e] = cb),
      close: async function () {
        fakeBrowser.closed = (fakeBrowser.closed || 0) + 1;
      },
    },
    page,
  };
}

test("profileHasWindowState detects an existing Chromium profile", () => {
  assert.equal(
    profileHasWindowState("/tmp/px-prof", (p) => p.endsWith("Local State")),
    true,
  );
  assert.equal(
    profileHasWindowState("/tmp/px-prof", (p) => p.endsWith("/Default")),
    true,
  );
  assert.equal(profileHasWindowState("/tmp/px-prof", () => false), false);
});

test("launchVisiblePage positions the window and hides automation flags", async () => {
  const profile = await mkdtemp(join(tmpdir(), "px-prof-"));
  try {
    const fb = fakeBrowser();
    let seen;
    const handle = await launchVisiblePage({
      bin: "/bin/chrome",
      profileDir: profile,
      placement: { x: 1380, y: 80, width: 1000, height: 840 },
      launch: async (o) => {
        seen = o;
        return fb.browser;
      },
    });
    assert.equal(handle.page, fb.page);
    assert.equal(seen.headless, false);
    assert.equal(seen.executablePath, "/bin/chrome");
    assert.equal(seen.userDataDir, profile);
    assert.equal(seen.defaultViewport, null);
    assert.deepEqual(seen.ignoreDefaultArgs, ["--enable-automation"]);
    assert.ok(seen.args.includes("--window-position=1380,80"));
    assert.ok(seen.args.includes("--window-size=1000,840"));

    // User closing the window notifies the caller; our own close() does not.
    let fired = 0;
    handle.onClosed(() => (fired += 1));
    fb.handlers.disconnected();
    fb.pageHandlers.close();
    assert.equal(fired, 2);
    await handle.close();
    fb.handlers.disconnected();
    assert.equal(fired, 2);
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("launchVisiblePage does not force size when the profile already has window state", async () => {
  const profile = await mkdtemp(join(tmpdir(), "px-prof-"));
  try {
    await writeFile(join(profile, "Local State"), "{}");
    const fb = fakeBrowser();
    let seen;
    const handle = await launchVisiblePage({
      bin: "/bin/chrome",
      profileDir: profile,
      placement: { x: 1380, y: 80, width: 1000, height: 840 },
      launch: async (o) => {
        seen = o;
        return fb.browser;
      },
    });
    assert.ok(!seen.args.includes("--window-position=1380,80"));
    assert.ok(!seen.args.includes("--window-size=1000,840"));
    await handle.close();
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("launchVisiblePage falls back to a throwaway profile when the saved one is locked", async () => {
  const profile = await mkdtemp(join(tmpdir(), "px-prof-"));
  try {
    const fb = fakeBrowser();
    const dirs = [];
    const handle = await launchVisiblePage({
      bin: "/bin/chrome",
      profileDir: profile,
      launch: async (o) => {
        dirs.push(o.userDataDir);
        if (o.userDataDir === profile) throw new Error("profile in use");
        return fb.browser;
      },
    });
    assert.equal(dirs.length, 2);
    assert.equal(dirs[0], profile);
    assert.notEqual(dirs[1], profile);
    await handle.close();
  } finally {
    await rm(profile, { recursive: true, force: true });
  }
});

test("launchVisiblePage reports a clear error when no browser is installed", async () => {
  await assert.rejects(
    () => launchVisiblePage({ bin: null, launch: async () => assert.fail("should not launch") }),
    (e) => e.code === "NO_BROWSER" || /No Chrome-compatible browser/.test(e.message),
  );
});
