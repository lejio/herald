# Herald — personal macOS install

Herald ships as a local `.app` / DMG. The desktop shell is Tauri; the job bridge runs on a **bundled Node.js** inside the app (no system Node install required).

## Requirements

- **macOS 12+**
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

The build copies `bridge/`, `vendor/career-ops`, production `node_modules`, and an official Node.js binary into the app resources via `scripts/prepare-bundle.mjs`.

## First launch

1. Drag **Herald** to Applications.
2. Open it. Unsigned builds are blocked by Gatekeeper until you create an exception:
   1. Attempt to open the application.
   2. Open **System Settings**.
   3. Go to **Privacy & Security**.
   4. Click **Open Anyway**.
   5. Confirm your decision.

   This creates an exception for Herald without disabling system-wide security. (You can also right-click → **Open** the first time.)
3. Herald starts the Node bridge automatically and creates data at:

   `~/Library/Application Support/Herald`

   Dev checkouts use sibling `../herald-data` (auto-migrated from `../project-x-data` if that still exists).

4. Onboarding runs a **system check**, then profile setup, then an **AI** step (Codex CLI or ChatGPT API).

## Background scans and menu bar

The installed app registers a per-user macOS LaunchAgent on first launch. It starts at login and keeps scheduled scans running after you close the window or choose **Quit Herald**. The service checks for due scans once a minute. Scans require an awake Mac and a logged-in user. Schedules resume at their next slot after sleep or logout.

The Herald menu bar item shows the current Inbox count. **Open Inbox** brings the pipeline forward, and **Focused Apply** starts a session with the jobs in Filtered. Closing the window leaves the menu available. Quitting Herald removes the menu until you reopen the app.

If the menu reports **Background scans unavailable**, open the copy installed in Applications and check that macOS allows Herald to run in the background. Service logs are in `~/Library/Logs/Herald`.

When uninstalling Herald, unload its background service and remove its registration before deleting the app:

```sh
launchctl bootout "gui/$(id -u)/com.pranav.herald.bridge"
rm "$HOME/Library/LaunchAgents/com.pranav.herald.bridge.plist"
```

## Move to another computer

1. On the old computer, open **Settings → Data & reset**, choose **Export backup**, and use **Show in Finder** to locate the `.heraldbackup` file.
2. Copy the file to the new computer. It contains personal data, so keep it somewhere private.
3. Open Herald on the new computer and choose **Restore from backup** on the welcome screen. You can also restore from **Settings → Data & reset** after setup.

The backup carries your profile, job pipeline and status history, company blacklist, sources, preferences, schedules, assistant history, and CV files, including the master CV. Restoring replaces the current job-search data and saves a recovery backup in Herald's `exports` folder. Sign in to job sites and reconnect AI and Freehire on the new computer.

## Environment overrides

| Variable | Purpose |
|---|---|
| `HERALD_DATA` / `PROJECT_X_DATA` / `CAREER_OPS_ROOT` | Data folder |
| `HERALD_DB` / `PROJECT_X_DB` | SQLite path |
| `HERALD_BRIDGE_PORT` / `PROJECT_X_BRIDGE_PORT` | Bridge port (default `1470`) |
| `HERALD_BROWSER_BIN` / `PROJECT_X_BROWSER_BIN` | Chromium binary |
| `HERALD_OBSCURA_BIN` / `PROJECT_X_OBSCURA_BIN` | Obscura binary |
| `HERALD_SPAWN_BRIDGE` / `PROJECT_X_SPAWN_BRIDGE` | Force bridge spawn (`1`) in Tauri |
| `HERALD_NODE_BIN` / `PROJECT_X_NODE_BIN` | Override Node binary (default: bundled, then system) |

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
- Bundled Chromium (system Chrome/Brave/Edge/Arc is still required for Apply and CV PDFs)
