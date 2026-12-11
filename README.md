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

This loads `career-ops-ref/templates/portals.example.yml` (~205 companies + 32 boards), overlays title/location/salary/`max_posting_age_days` from `career-ops-data/portals.yml`, backs up the current file, and writes `project-x-data/portals.yml`. You can also use **Sources → Career pages → Import seed** in the UI (or the starter-list step in onboarding).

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
| `PROJECT_X_OBSCURA_BIN` | `../career-ops-tools/obscura-v0.2.6/obscura` (or `CAREER_OPS_OBSCURA_BIN`) | Obscura binary for reverse-ATS **Liveness**, inbox **Verify** and Apply mode's hidden browser (not used by the desktop app's embedded browser) |

### Obscura CDP liveness (reverse ATS)

Find jobs → **Reverse ATS discovery** can verify matches with Obscura instead of Playwright:

1. Install a **render + stealth** Obscura build that supports `obscura serve` (the no-render archive used for fetch-only extraction is not enough for CDP).
2. Point `PROJECT_X_OBSCURA_BIN` at that binary (and keep `obscura-worker` beside it).
3. Enable **Liveness (Obscura)** on the Find jobs form.

Project X starts `obscura serve --stealth` on a loopback port (anonymous: no `--storage-dir`), connects via `puppeteer-core`, and checks each match in a fresh browser context before writing the inbox.

## Using the app

There is no sidebar. A floating **dock** at the bottom holds the whole app:

| Dock item | What lives there |
|---|---|
| **Pipeline** | Your jobs by stage (Inbox, Applied, Interview, Rejected, Accepted, Skip) with details and **Apply**. |
| **Discover** | Scans, schedules and the activity log. |
| **Sources** | Companies you follow (details open in a slide-over), career pages and job boards. |
| **Preferences** | Titles, seniority, locations, salary and posting age. Autosaves; applies to the next scan. |
| Search / <kbd>⌘K</kbd> | Command palette: jump anywhere, run a scan, switch theme, replay tours. |
| Avatar | **Profile** (everything applications ask for, plus all your CVs). |
| Gear | **Settings** (appearance, storage, AI, tracking limits, tours, data and reset). |

Other shortcuts: `⌘1`–`⌘5` jump between pages, `⌘,` opens Settings, `g` then `j`/`d`/`s`/`f`/`u` navigates (Pipeline, Discover, Sources, Preferences, Profile), `?` lists everything. Old `#/jobs`, `#/scan`, `#/portals`, `#/filters` and `#/companies` links still redirect to the new pages.

### Profile and CVs

**Profile** is one autosaving page: basics, contact and address, links, **work authorization** (status such as F-1 OPT/CPT/STEM OPT, sponsorship now and in the future, start date, notice), background (title, experience, salary, education, skills), optional **voluntary self-identification** (gender, race, Hispanic/Latino, veteran, disability, LGBTQ+, country of origin, citizenship; every field can be "Decline to answer") and an **answer bank** for questions applications repeat. Completeness shows at the top.

The **CV library** holds any number of CVs (PDF, Word, RTF or text, 10 MB max), stored under `<data>/data/cvs/`. Mark one as the default, relabel and tag them, preview or download. Anything uploaded or generated anywhere in the app is added there through one helper (`registerCv` in `bridge/cvs.mjs`). Cover letters are intentionally not part of this. A resume saved by an older version is migrated automatically.

### Settings

- **Appearance**: light/dark/system, six palettes (Aurora, Paper, Midnight, Forest, Sunset, Mono), density and font. Applied instantly with no flash on launch.
- **Storage**: what uses disk space, with per-item clear (cached job details, scan history, activity log, apply-browser profile).
- **AI**, **Tracking limits**, **Help & tours** (replay any guided tour) and **Data & reset** (export to `<data>/exports/`, redo setup, reset preferences / jobs / profile / everything).

### Apply mode

Press **Apply** on a job (or `a`) and the app switches to a focused view with no dock and no tabs: the application page fills the left side and an **assist rail** (resizable, collapsible) sits on the right. A thin top bar shows the job, progress (Open, Fill, Review, Submit), a full-screen toggle (desktop) and a button to hide the rail. `Esc` goes back to the pipeline.

The rail walks you through the form one field at a time (with **Prev / Next**), offers **Autofill from your profile** (shows how many empty fields it recognises; it never overwrites and never touches passwords), a **CV picker** (the attach button on file fields uses the CV you chose), saved answers for text questions, and an inline **Submit** confirmation. After submitting you can **Mark as applied** and jump to the **next job in your inbox**. The first time you open it a short tour explains each part.

How the page is shown depends on where you run the app:

- **Desktop app (Tauri, macOS): embedded browser.** The application page opens in a native webview *inside* the Project X window (WKWebView) on the left of Apply mode. Click, sign in or solve a CAPTCHA directly in it; ATS logins persist between sessions (macOS 14+). Needs no Chrome and no Obscura. Because a native webview always paints above HTML, overlays (dialogs, menus, guided tours) temporarily hide it.
- **Plain browser dev mode (`npm run dev:app`): bridge browser.** A real Chrome window placed beside the app (or the hidden Obscura browser) driven over CDP by the Node bridge. Use the checkbox on the left to switch to hidden Obscura (also the fallback if no Chrome-compatible browser is found). Chrome, Brave, Chromium, Edge or Arc is auto-detected; set `PROJECT_X_BROWSER_BIN` to choose one. The window uses a dedicated profile under the data root (`apply-browser-profile`).

Both modes share the same flow:

- It finds the application form (following an Apply button or an embedded Greenhouse / Lever / Ashby / Workable frame if needed) and takes you to the first required field.
- Autofill covers name, email, phone, address, links, work authorization and sponsorship, education, salary, start date, and (when you've filled them in) the voluntary self-ID questions, including dropdowns and radio groups. Your answer bank fills matching free-text questions.
- Attaching a CV (embedded mode) builds the file inside the page and assigns it to the input (or dispatches a drop on a dropzone). Some ATS use custom uploaders this can't reach; attach the file in the page itself for those.
- **Submit application** asks for explicit confirmation first. Nothing is sent until you confirm, and the job is only marked Applied if you choose **Mark as applied**.
- Hidden Obscura mode with a **render** build also shows a live preview of the page; with the default no-render build it runs in fields-only mode.
- Limits: the embedded view runs scripts in the page's main frame, so forms inside nested third-party iframes (other than the known ATS frames above) aren't scanned. Password fields are never filled. CAPTCHAs and anti-bot walls need you. Hidden Obscura mode can't upload files and can't run while **Verify** is using the same hidden browser. Only one apply session runs at a time.
- Embedded-view internals: Rust commands in `src-tauri/src/apply_webview.rs` (`apply_open` / `apply_eval` / …, requires Tauri's `unstable` multiwebview feature); scan/fill scripts live in `shared/apply-core.mjs` and are reused by the bridge; the in-app driver is `src/lib/native-apply.ts`; the Apply mode UI is `src/pages/ApplyMode.tsx` and `src/components/apply/`. The full-screen toggle needs the `core:window:allow-set-fullscreen` capability (already in `src-tauri/capabilities/default.json`).

### First run and guided tours

A full-screen setup walks through Welcome, CV upload, About you, Work authorization, What you want, Sources, Theme and Done. Progress is saved, so quitting midway resumes where you stopped; every step but the first can be skipped. Guided tours (built with driver.js) cover the dock, Pipeline, Discover, Profile and Apply mode, run once automatically and can be replayed from **Settings → Help & tours** or the command palette.

## Concepts

- **Tracked company** — one employer ATS / careers page.
- **Job board** — multi-employer aggregator or feed.
- Only entries with `enabled !== false` are scanned.

## Smoke test

1. **Sources → Career pages / Job boards** → confirm ~205 companies / 32 boards after import; logos appear. **Preferences** shows your title/location lists
2. **Discover → Scans** → start a scan (dry-run first if you like)
3. **Pipeline → Inbox** → after a real scan, confirm jobs appear with logos; press `a` on one to enter Apply mode

## Scope (v1)

Included: portal CRUD + import, scan filters UI, portals scan flags (dry-run, verify, since, posted-after/before, throttle, blacklist, rediscover-404), reverse ATS (`scan-ats-full`) with since / scan depth / shuffle / VC seeds / Obscura CDP liveness, schedules, live log, inbox triage, auto logos.  
Also included: guided Apply mode (embedded in-app browser in the desktop app, human-confirmed submit, CV library and attach). Not included: unattended auto-apply, Compass, AI explore, ATS source picker, history-seeds / resume for reverse ATS.
