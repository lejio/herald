#!/usr/bin/env node
/**
 * Prepare src-tauri/resources/runtime for Herald macOS packaging.
 * Copies bridge + career-ops vendor trees, installs production Node deps,
 * and embeds an official Node.js binary so packaged apps need no system Node.
 */
import {
  chmodSync,
  copyFileSync,
  cpSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

/** Pinned Node 22 LTS — must satisfy bridge/deps.mjs (22.13+). */
const NODE_BUNDLE_VERSION = "22.24.0";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dest = join(root, "src-tauri", "resources", "runtime");
const nodeCache = join(root, "src-tauri", "resources", ".node-cache");

function copyDir(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, dereference: true });
}

function darwinArch() {
  if (process.arch === "arm64") return "arm64";
  if (process.arch === "x64") return "x64";
  throw new Error(
    `Herald: unsupported arch for bundled Node (${process.arch}); need arm64 or x64`,
  );
}

async function downloadFile(url, outPath) {
  const res = await fetch(url);
  if (!res.ok || !res.body) {
    throw new Error(`Herald: download failed (${res.status}) ${url}`);
  }
  mkdirSync(dirname(outPath), { recursive: true });
  await pipeline(Readable.fromWeb(res.body), createWriteStream(outPath));
}

/**
 * Fetch official Node macOS tarball (cached) and install bin/node + LICENSE
 * under runtime/node/.
 */
async function embedBundledNode() {
  if (process.platform !== "darwin") {
    throw new Error(
      `Herald: bundled Node packaging is macOS-only (got ${process.platform})`,
    );
  }

  const arch = darwinArch();
  const ver = NODE_BUNDLE_VERSION;
  const base = `node-v${ver}-darwin-${arch}`;
  const tarName = `${base}.tar.gz`;
  const url = `https://nodejs.org/dist/v${ver}/${tarName}`;
  const tarPath = join(nodeCache, tarName);
  const extractDir = join(nodeCache, `extract-${base}`);
  const nodeDest = join(dest, "node");

  if (!existsSync(tarPath)) {
    console.log(`Herald: downloading Node v${ver} (${arch})…`);
    await downloadFile(url, tarPath);
  } else {
    console.log(`Herald: using cached Node tarball ${tarName}`);
  }

  rmSync(extractDir, { recursive: true, force: true });
  mkdirSync(extractDir, { recursive: true });

  const tar = spawnSync(
    "tar",
    ["-xzf", tarPath, "-C", extractDir, `${base}/bin/node`, `${base}/LICENSE`],
    { stdio: "inherit" },
  );
  if (tar.status !== 0) {
    throw new Error(`Herald: failed to extract ${tarName}`);
  }

  const extractedNode = join(extractDir, base, "bin", "node");
  const extractedLicense = join(extractDir, base, "LICENSE");
  if (!existsSync(extractedNode)) {
    throw new Error(`Herald: extracted Node binary missing at ${extractedNode}`);
  }

  mkdirSync(join(nodeDest, "bin"), { recursive: true });
  copyFileSync(extractedNode, join(nodeDest, "bin", "node"));
  chmodSync(join(nodeDest, "bin", "node"), 0o755);
  if (existsSync(extractedLicense)) {
    copyFileSync(extractedLicense, join(nodeDest, "LICENSE"));
  }

  // Drop extract tree; keep the .tar.gz cache for rebuilds.
  rmSync(extractDir, { recursive: true, force: true });

  const check = spawnSync(join(nodeDest, "bin", "node"), ["-p", "process.versions.node"], {
    encoding: "utf8",
  });
  if (check.status !== 0) {
    throw new Error("Herald: bundled Node binary failed to run");
  }
  const reported = (check.stdout || "").trim();
  console.log(`Herald: bundled Node ${reported} → ${join(nodeDest, "bin", "node")}`);
}

async function main() {
  console.log("Herald: preparing bundle runtime at", dest);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });

  copyDir(join(root, "bridge"), join(dest, "bridge"));
  // Bridge imports ../shared/* (apply-core, cv helpers) — must sit next to bridge/.
  copyDir(join(root, "shared"), join(dest, "shared"));
  copyDir(join(root, "vendor", "career-ops"), join(dest, "vendor", "career-ops"));
  copyDir(join(root, "vendor", "career-ops-overlay"), join(dest, "vendor", "career-ops-overlay"));
  cpSync(join(root, "package.json"), join(dest, "package.json"));
  if (existsSync(join(root, "package-lock.json"))) {
    cpSync(join(root, "package-lock.json"), join(dest, "package-lock.json"));
  }

  console.log("Herald: npm ci --omit=dev in runtime…");
  const npm = spawnSync("npm", ["ci", "--omit=dev"], {
    cwd: dest,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (npm.status !== 0) {
    console.warn("Herald: npm ci failed; falling back to npm install --omit=dev");
    const install = spawnSync("npm", ["install", "--omit=dev"], {
      cwd: dest,
      stdio: "inherit",
      shell: process.platform === "win32",
    });
    if (install.status !== 0) {
      console.error("Herald: failed to install production dependencies for the bundle");
      process.exit(install.status || 1);
    }
  }

  await embedBundledNode();

  console.log("Herald: runtime bundle ready");
}

main().catch((err) => {
  console.error(err?.message || err);
  process.exit(1);
});
