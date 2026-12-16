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

The native menu bar displays **Herald** followed by the number of jobs in Focused Apply. A spinner beside Herald and in the top menu row animates while a scanner is running. **Scans** lists every scanner, its latest result, and all saved schedules with enable/disable checkboxes, last runs, and next runs. Paused schedules retain their settings; disabling a schedule does not cancel a scan already running. An unscheduled scanner offers **Enable daily scans (every 24 hours)**, with the first run 24 hours later. **Activity** shows current work with progress and the eight most recent events. Status refreshes every two seconds; times use the local timezone. If the scanner service is unavailable, controls are disabled until it reconnects. **Focused Apply** starts a session with the jobs in Filtered. **Open Inbox** shows the separate Inbox count and brings the pipeline forward.

- **Herald → Quit Herald** (`⌘Q`) closes the desktop window and removes Herald from the Dock. The menu bar and scheduled scans stay active. Choose **Open Herald** in the menu bar to reopen the desktop window.
- **Menu bar → Quit Herald and Stop Scans** closes the desktop window, removes the menu bar item, and stops the scanner service, including active scans. Saved schedules resume when you open Herald again.

If the menu reports **Background scans unavailable**, open the copy installed in Applications and check that macOS allows Herald to run in the background. Service logs are in `~/Library/Logs/Herald`.

To uninstall Herald, choose **Quit Herald and Stop Scans** before deleting the app. If Herald cannot open, unload the service and remove its registration manually:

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
- `public/herald-mark.png` — square wordmark
- `src-tauri/icons/herald-dock.svg` — rounded macOS Dock icon source
- `src-tauri/icons/icon.icns` — bundled macOS Dock icon

To regenerate the Dock icon after editing its SVG, use `rsvg-convert` and the Tauri CLI.

```bash
icon_tmp=$(mktemp -d)
rsvg-convert -w 1024 -h 1024 -o "$icon_tmp/dock.png" src-tauri/icons/herald-dock.svg
npm run tauri -- icon "$icon_tmp/dock.png" --output "$icon_tmp/icons"
cp "$icon_tmp/icons/icon.icns" src-tauri/icons/icon.icns
```

## Not in this pass

- Apple notarization / Gatekeeper stapling
- Auto-updater channel
- Bundled Chromium (system Chrome/Brave/Edge/Arc is still required for Apply and CV PDFs)
