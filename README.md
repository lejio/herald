# Project X

Local desktop/web UI for **portals**, **job scanning**, and an **inbox** of found jobs.

v1 wraps the upstream Career Ops scanner in [`../career-ops-ref`](../career-ops-ref) (pinned commit in `../career-ops-ref/PROJECT_X_PINNED_COMMIT.txt`). Your customized `career-ops` / Compass installs are left alone.

Data lives in [`../project-x-data`](../project-x-data). **SQLite** (`project-x.sqlite`) is the source of truth for portals, filters, inbox, and scan history. The bridge still exports `portals.yml` / `data/pipeline.md` / TSV files so the upstream Career Ops scanner can read and write them, then syncs results back into SQLite.

## Requirements

- Node.js 22.13+ (or 23.4+)
- For the native shell: Rust (rustup) + Xcode CLT on macOS

## Quick start (browser — hot reload)

```bash
cd project-x
npm install
npm start          # bridge on :1470 + Vite on :1420
```

Open http://localhost:1420. React/CSS edits hot-reload immediately. Bridge/API edits need a bridge restart (`npm run bridge`).

### Import portals (stock seed + your filters)

```bash
npm run import:portals
```

This loads `career-ops-ref/templates/portals.example.yml` (~205 companies + 32 boards), overlays title/location/salary/`max_posting_age_days` from `career-ops-data/portals.yml`, backs up the current file, and writes `project-x-data/portals.yml`. You can also use **Portals → Import stock seed** in the UI.

## Tauri desktop

```bash
npm run tauri:dev  # bridge + native window (starts Vite if needed)
```

You can run **`npm start` and `npm run tauri:dev` together**: Tauri reuses the Vite already on `:1420` instead of starting a second one. Or use only `tauri:dev` — it starts Vite itself.

`npm run tauri:dev` adds `~/.cargo/bin` to PATH automatically. For a permanent fix in new terminals:

```bash
source "$HOME/.cargo/env"
# or add that line to ~/.zshrc
```

Packaged builds can spawn the bridge with `PROJECT_X_SPAWN_BRIDGE=1` (requires `node` on PATH).

## Updates (stub)

`@tauri-apps/plugin-updater` is installed for a future release channel. Signing keys and endpoints are **not** wired yet. When ready:

1. Generate updater keys (`tauri signer generate`)
2. Add `plugins.updater` to `src-tauri/tauri.conf.json` with your pubkey + release JSON URL
3. Register `tauri_plugin_updater` in Rust and check on launch

App updates are separate from pulling newer `career-ops-ref` commits.

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `CAREER_OPS_CODE_ROOT` | `../career-ops-ref` | Scanner checkout |
| `CAREER_OPS_ROOT` / `PROJECT_X_DATA` | `../project-x-data` | User data |
| `PROJECT_X_DB` | `$DATA/project-x.sqlite` | SQLite database |
| `PROJECT_X_BRIDGE_PORT` | `1470` | Bridge HTTP port |
| `PROJECT_X_OBSCURA_BIN` | `../career-ops-tools/obscura-v0.2.6/obscura` (or `CAREER_OPS_OBSCURA_BIN`) | Obscura binary for reverse-ATS **Liveness**, inbox **Verify** and the Apply panel's hidden mode (not used by the desktop app's embedded browser) |

### Obscura CDP liveness (reverse ATS)

Find jobs → **Reverse ATS discovery** can verify matches with Obscura instead of Playwright:

1. Install a **render + stealth** Obscura build that supports `obscura serve` (the no-render archive used for fetch-only extraction is not enough for CDP).
2. Point `PROJECT_X_OBSCURA_BIN` at that binary (and keep `obscura-worker` beside it).
3. Enable **Liveness (Obscura)** on the Find jobs form.

Project X starts `obscura serve --stealth` on a loopback port (anonymous: no `--storage-dir`), connects via `puppeteer-core`, and checks each match in a fresh browser context before writing the inbox.

### Apply panel

On the **Jobs** page, select a job and press **Apply** (or `a`). Project X opens the job's application link and shows the form in the right-hand panel; the panel guides you through the fields and keeps them in sync with the page. How the page is shown depends on where you run the app:

- **Desktop app (Tauri, macOS): embedded browser.** The application page opens in a native webview *inside* the Project X window (WKWebView), docked in the panel above the field list. You can click, sign in or solve a CAPTCHA directly in it; ATS logins persist between sessions (macOS 14+). Widen the panel with the drag handle for desktop-width pages. Needs no Chrome and no Obscura.
- **Plain browser dev mode (`npm run dev:app`): bridge browser.** A real Chrome window placed beside the app (or the hidden Obscura browser) driven over CDP by the Node bridge. Untick **Show browser window beside this app** to use hidden Obscura (also the fallback if no Chrome-compatible browser is found). Chrome, Brave, Chromium, Edge or Arc is auto-detected; set `PROJECT_X_BROWSER_BIN` to choose one. The window uses a dedicated profile under the data root (`apply-browser-profile`).

Both modes share the same flow:

- It finds the application form (following an Apply button or an embedded Greenhouse / Lever / Ashby / Workable frame if needed) and takes you to the first required field. **Prev / Next** walk you through the rest.
- Fill each field in the panel; values are applied to the real page. **Fill from profile** is optional and only fills empty name / email / phone / LinkedIn / GitHub / website / location fields from your Profile.
- **Attach resume** (embedded mode): save a resume under **Settings → Resume** (PDF, Word, RTF or text, 10 MB max, stored under `<data>/data/resume/`). The button on a file field builds the file inside the page and assigns it to the input (or dispatches a drop on a dropzone). Some ATS use custom uploaders this can't reach; attach the file in the page itself for those.
- **Submit application** asks for explicit confirmation first. Nothing is sent until you confirm, and the job is only marked Applied if you choose **Mark as applied** (or `Shift+A`) afterward.
- Hidden Obscura mode with a **render** build also shows a live preview of the page; with the default no-render build it runs in fields-only mode.
- Limits: the embedded view runs scripts in the page's main frame, so forms inside nested third-party iframes (other than the known ATS frames above) aren't scanned. Password fields are never filled. CAPTCHAs and anti-bot walls need you. Hidden Obscura mode can't upload files and can't run while **Verify** is using the same hidden browser. Only one apply session runs at a time.
- Embedded-view internals: Rust commands in `src-tauri/src/apply_webview.rs` (`apply_open` / `apply_eval` / …, requires Tauri's `unstable` multiwebview feature); scan/fill scripts live in `shared/apply-core.mjs` and are reused by the bridge; the in-app driver is `src/lib/native-apply.ts`.

## Concepts

- **Tracked company** — one employer ATS / careers page.
- **Job board** — multi-employer aggregator or feed.
- Only entries with `enabled !== false` are scanned.

## Smoke test

1. **Portals** → confirm ~205 companies / 32 boards after import; logos appear; filters show your title/location lists
2. **Scan** → pick a company from the datalist, enable dry-run, open Advanced flags if needed, start
3. **Inbox** → after a real scan, confirm jobs appear with logos; mark done / remove

## Scope (v1)

Included: portal CRUD + import, scan filters UI, portals scan flags (dry-run, verify, since, posted-after/before, throttle, blacklist, rediscover-404), reverse ATS (`scan-ats-full`) with since / scan depth / shuffle / VC seeds / Obscura CDP liveness, schedules, live log, inbox triage, auto logos.  
Also included: guided apply panel (embedded in-app browser in the desktop app, human-confirmed submit, resume attach). Not included: unattended auto-apply, Compass, AI explore, ATS source picker, history-seeds / resume for reverse ATS.
