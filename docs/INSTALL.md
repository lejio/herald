# Herald — personal macOS install

Herald ships as a local `.app` / DMG. The desktop shell is Tauri; the job bridge still runs on **Node.js** on your Mac.

## Requirements

- **macOS 12+**
- **Node.js 22.13+** (or 23.4+) on your PATH — [nodejs.org](https://nodejs.org/)
- A Chromium browser (**Chrome**, Brave, Edge, or Arc) for Apply and CV PDFs
- Optional: Obscura binary for Reverse ATS liveness (`HERALD_OBSCURA_BIN`)

## Build a DMG (developer machine)

From the repo:

```bash
git submodule update --init --depth 1 vendor/career-ops
npm install
npm run setup:career-ops
npm run dist
```

Artifacts land under `src-tauri/target/release/bundle/` (`dmg` + `macos`).

The build copies `bridge/`, `vendor/career-ops`, and production `node_modules` into the app resources via `scripts/prepare-bundle.mjs`.

## First launch

1. Drag **Herald** to Applications.
2. Open it (unsigned builds: right-click → Open the first time).
3. Herald starts the Node bridge automatically and creates data at:

   `~/Library/Application Support/Herald`

   Dev checkouts use sibling `../herald-data` (auto-migrated from `../project-x-data` if that still exists).

4. Onboarding runs a **system check**, then profile setup, then an optional **ChatGPT API** step.

## Environment overrides

| Variable | Purpose |
|---|---|
| `HERALD_DATA` / `PROJECT_X_DATA` / `CAREER_OPS_ROOT` | Data folder |
| `HERALD_DB` / `PROJECT_X_DB` | SQLite path |
| `HERALD_BRIDGE_PORT` / `PROJECT_X_BRIDGE_PORT` | Bridge port (default `1470`) |
| `HERALD_BROWSER_BIN` / `PROJECT_X_BROWSER_BIN` | Chromium binary |
| `HERALD_OBSCURA_BIN` / `PROJECT_X_OBSCURA_BIN` | Obscura binary |
| `HERALD_SPAWN_BRIDGE` / `PROJECT_X_SPAWN_BRIDGE` | Force bridge spawn (`1`) in Tauri |

## Logo

Current mark is a black-and-white **Herald** wordmark:

- `public/herald-mark.svg` — in-app / favicon
- `public/herald-mark.png` — 1024×1024 master for Tauri icons
- `src-tauri/icons/` — regenerated dock / installer icons

To replace later:

```bash
cp /path/to/herald-logo.png public/herald-mark.png
npm run tauri -- icon public/herald-mark.png
```

## Not in this pass

- Apple notarization / Gatekeeper stapling
- Auto-updater channel
- Bundled Node runtime (system Node is required)
