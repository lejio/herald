# Herald

Local desktop/web UI for **portals**, **job scanning**, and an **inbox** of found jobs.

v1 wraps the upstream Career Ops scanner as a **git submodule** at [`vendor/career-ops`](vendor/career-ops) (pin in [`vendor/CAREER_OPS_PINNED_COMMIT.txt`](vendor/CAREER_OPS_PINNED_COMMIT.txt)). Herald-specific modes/patches live in [`vendor/career-ops-overlay`](vendor/career-ops-overlay). Your customized `career-ops` / Compass installs are left alone. Details: [docs/CAREER_OPS.md](docs/CAREER_OPS.md).

**Data:** fresh installs use `~/Library/Application Support/Herald` (`herald.sqlite`). Dev checkouts use sibling [`../herald-data`](../herald-data) (auto-migrated from `../project-x-data` when present). Override with `HERALD_DATA` / `PROJECT_X_DATA` / `CAREER_OPS_ROOT`. The bridge still exports `portals.yml` / `data/pipeline.md` / TSV files for the Career Ops scanner.

Personal macOS DMG instructions: [docs/INSTALL.md](docs/INSTALL.md).

## Requirements

- Node.js 22.13+ (or 23.4+)
- For the native shell: Rust (rustup) + Xcode CLT on macOS
- Career Ops submodule (see below)

## Quick start (browser — hot reload)

```bash
cd project-x   # checkout folder name; parent Workspace/Project X left as-is
git submodule update --init --depth 1 vendor/career-ops
npm install
npm run setup:career-ops   # pin checkout + npm install in submodule + overlay sync
npm start                  # bridge on :1470 + Vite on :1420
```

Open http://localhost:1420. React/CSS edits hot-reload immediately. Bridge/API edits need a bridge restart (`npm run bridge`).

### Import portals (stock seed + your filters)

```bash
npm run import:portals
```

This loads `vendor/career-ops/templates/portals.example.yml` (~205 companies + 32 boards), overlays title/location/salary/`max_posting_age_days` from `career-ops-data/portals.yml`, backs up the current file, and writes `herald-data/portals.yml`. You can also use **Sources → Career pages → Import seed** in the UI (or the starter-list step in onboarding).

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

Packaged release builds spawn the bridge by default (requires `node` on PATH). Override with `HERALD_SPAWN_BRIDGE=1` / `PROJECT_X_SPAWN_BRIDGE=1`. Build a DMG with `npm run dist` (see [docs/INSTALL.md](docs/INSTALL.md)).

## Updates (stub)

`@tauri-apps/plugin-updater` is installed for a future release channel. Signing keys and endpoints are **not** wired yet. When ready:

1. Generate updater keys (`tauri signer generate`)
2. Add `plugins.updater` to `src-tauri/tauri.conf.json` with your pubkey + release JSON URL
3. Register `tauri_plugin_updater` in Rust and check on launch

App updates are separate from bumping the career-ops submodule pin (see [docs/CAREER_OPS.md](docs/CAREER_OPS.md)).

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `CAREER_OPS_CODE_ROOT` | `vendor/career-ops` (fallback `../career-ops-ref`) | Scanner checkout |
| `CAREER_OPS_ROOT` / `HERALD_DATA` / `PROJECT_X_DATA` | Application Support/Herald (or sibling `../herald-data`) | User data |
| `HERALD_DB` / `PROJECT_X_DB` | `$DATA/herald.sqlite` | SQLite database |
| `HERALD_BRIDGE_PORT` / `PROJECT_X_BRIDGE_PORT` | `1470` | Bridge HTTP port |
| `HERALD_BRIDGE_URL` / `PROJECT_X_BRIDGE_URL` | `http://127.0.0.1:1470` | Base URL used by the MCP server (`npm run mcp`) |
| `HERALD_OBSCURA_BIN` / `PROJECT_X_OBSCURA_BIN` | `../career-ops-tools/obscura-v0.2.6/obscura` (or `CAREER_OPS_OBSCURA_BIN`) | Obscura binary for reverse-ATS **Liveness**, inbox **Verify** and Apply mode's hidden browser (not used by the desktop app's embedded browser) |
| `HERALD_BROWSER_BIN` / `PROJECT_X_BROWSER_BIN` | auto-detect Chrome/etc. | Visible Apply browser |

### Obscura CDP liveness (reverse ATS)

Find jobs → **Reverse ATS discovery** can verify matches with Obscura instead of Playwright:

1. Install a **render + stealth** Obscura build that supports `obscura serve` (the no-render archive used for fetch-only extraction is not enough for CDP).
2. Point `HERALD_OBSCURA_BIN` (or `PROJECT_X_OBSCURA_BIN`) at that binary (and keep `obscura-worker` beside it).
3. Enable **Liveness (Obscura)** on the Find jobs form.

Herald starts `obscura serve --stealth` on a loopback port (anonymous: no `--storage-dir`), connects via `puppeteer-core`, and checks each match in a fresh browser context before writing the inbox.

## Using the app

There is no sidebar. A floating **dock** at the bottom holds the whole app:

| Dock item | What lives there |
|---|---|
| **Pipeline** | Your jobs by stage (Inbox, Applied, Interview, Rejected, Accepted, Skip) with details and **Apply**. |
| **Discover** | Scans, schedules and the activity log. |
| **Sources** | Companies you follow (details open in a slide-over), career pages and job boards. |
| **Preferences** | Titles, seniority, locations, salary and posting age. Autosaves; applies to the next scan. |
| Search / <kbd>⌘K</kbd> | Command palette: jump anywhere, run a scan, switch theme, replay tours. |
| CVs (dock) | **CVs**: favourites, the master CV and the CV studio. |
| Avatar | **Profile** (everything applications ask for). |
| Gear | **Settings** (appearance, storage, AI, tracking limits, tours, data and reset). |

Other shortcuts: `⌘1`–`⌘6` jump between pages, `⌘,` opens Settings, `g` then `j`/`d`/`s`/`f`/`u` navigates (Pipeline, Discover, Sources, Preferences, Profile), `?` lists everything. Old `#/jobs`, `#/scan`, `#/portals`, `#/filters` and `#/companies` links still redirect to the new pages.

### Profile and CVs

**Profile** is one autosaving page: basics, contact and address, links, **work authorization** (status such as F-1 OPT/CPT/STEM OPT, sponsorship now and in the future, start date, notice), background (title, experience, salary, education, skills), optional **voluntary self-identification** (gender, race, Hispanic/Latino, veteran, disability, LGBTQ+, country of origin, citizenship; every field can be "Decline to answer") and an **answer bank** for questions applications repeat. Completeness shows at the top.

### CVs

CVs have their own page (`#/cvs`, <kbd>⌘6</kbd>) with three tabs.

- **Favourites** is the library: any number of uploaded or generated CVs (PDF, Word, RTF or text, 10 MB max), stored under `<data>/data/cvs/`. Favourites are offered first in Apply mode, then the rest. The default is always a favourite. Anything uploaded or generated anywhere in the app is added through one helper (`registerCv` in `bridge/cvs.mjs`). A resume saved by an older version is migrated and counts as a favourite.
- **Master CV** is the one place your career facts live (roles with bullets, projects, education, skills, certifications, awards), saved to `<data>/data/cv-master.json`. Contact details still come from Profile. **Import from a CV** asks your AI provider to transcribe an uploaded CV into these fields. It copies wording, never improves it, flags numbers that are not in the source, and changes nothing until you confirm.
- **Studio** builds a CV from the master with a live PDF preview. Choose length (**1 page by default**, 2 pages, or no limit), paper, font, education first, a headline and summary for this CV, and which items to include. Save it as a favourite and/or your default. When you change the master, generated CVs are flagged **Out of date** and can be rebuilt in one click.

Coming from career-ops? `node scripts/import-career-ops-cv.mjs [path/to/cv.md] [--dry-run] [--force]` reads its `cv.md` (default `../career-ops-data/cv.md`) into the master without AI. Sections the master has no place for (publications, leadership, work authorization) are listed rather than imported, and an existing master is backed up before `--force` replaces it.

**Template and page-fit engine.** The template is one ATS-friendly HTML layout (single column, real text, system fonts) rendered to PDF by your installed Chrome or Chromium (the same one the apply browser uses). HTML was chosen over LaTeX because it needs no TeX install and can be measured in the same engine that prints it. The page limit is enforced by a deterministic engine (`bridge/cv-fit.mjs`), not by AI: it tightens type size, line spacing and margins in five steps (never below 9.5pt), and only then leaves out the lowest-value bullets (later bullets of older roles first, then extra projects, certifications and awards). Your first bullet per role, education and skills are never dropped. The result is checked against the real PDF page count and retried with more margin if it spills, and the studio shows what it trimmed. The master is never modified.

### Settings

- **Appearance**: light/dark/system, six palettes (Aurora, Paper, Midnight, Forest, Sunset, Mono), density and font. Applied instantly with no flash on launch.
- **Storage**: what uses disk space, with per-item clear (cached job details, scan history, activity log, apply-browser profile).
- **AI**, **Tracking limits**, **Help & tours** (replay any guided tour) and **Data & reset** (export to `<data>/exports/`, redo setup, reset preferences / jobs / profile / everything).

### MCP (Cursor chat)

Herald exposes a **Model Context Protocol** server so Cursor (or any MCP host) can read and drive the app from chat: pipeline jobs, scans, schedules, sources, profile/CVs, apply fields, and the page you are on.

**Prerequisites**

1. Bridge running (`npm start` or `npm run bridge`) on `127.0.0.1:1470`
2. For **live page / navigate / apply field** tools: the Herald UI open (it heartbeats context to the bridge and runs UI commands)

**Cursor config** (`~/.cursor/mcp.json` or project MCP settings):

```json
{
  "mcpServers": {
    "herald": {
      "command": "node",
      "args": ["/ABS/PATH/TO/project-x/mcp/server.mjs"],
      "env": {
        "HERALD_BRIDGE_URL": "http://127.0.0.1:1470"
      }
    }
  }
}
```

Or run `npm run mcp` from the repo (same entrypoint). Optional env: `HERALD_BRIDGE_URL` / `PROJECT_X_BRIDGE_URL` (default `http://127.0.0.1:1470`).

**Useful tools**

- `tool_help` — full param types/enums (some clients only show bare `name(args)` in MCP info; call this or read each tool’s description Parameters block)
- `count_jobs` — status totals (`status=skip` for skipped). Prefer this for “how many …?” questions
- `health` / `get_context` — bridge up? which page / apply fields?
- `list_jobs` / `set_job_status` / `start_scan` / `cancel_scan`
- `navigate` — change the open page (UI must be connected)
- `apply_get_fields` / `apply_fill_fields` / `apply_focus_field` / `apply_submit` (`confirm: true`)
- `get_profile` / `update_profile` / `list_cvs` / `get_cv_text`
- Destructive ops (`reset_data`, `clear_storage`, `clear_inbox`, …) require `confirm: true`
- Job status values: `inbox` | `applied` | `interview` | `rejected` | `accepted` | `skip` (alias `skipped`)

Resources: `herald://context`, `herald://health`, `herald://scan/active`.

Smoke test: `node mcp/smoke-test.mjs` (add `--live` when the bridge is up).

### Assistant

A floating sparkle button (bottom-right, or <kbd>⌘J</kbd>) opens an AI chat that is wired into the whole app. It needs the **ChatGPT API** and a key in **Settings → AI**. The key stays on the bridge.

- **Navigate**: "take me to my applied jobs", "open my CVs", "go to AI settings". It can only reach real pages (checked against the router).
- **Answer questions**: about the app, your profile, your CVs (text is extracted from PDF, DOCX, RTF and text files and cached beside the CV) and your jobs (including cached job descriptions).
- **Help with applications**: in Apply mode it can read the open form, fill fields, run the built-in autofill, attach a CV and draft answers from your profile, CV and memory. It only fills **empty** fields (unless you ask it to overwrite), never touches password fields, asks you instead of guessing, and **has no way to submit**: you still review and confirm the submit yourself.
- **Set your preferences**: "look for data science roles in Boston, minimum 130k" proposes changes to the Preferences page (titles, seniority, locations, salary, posting age). Like every save, it waits for your **Save**, and the page you're on updates live (profile, preferences and memory pages all refresh when the assistant saves).
- **Learn over time**: when you tell it something worth keeping (a link, name, preference, reusable answer) it *suggests* saving it as a memory, or updating your profile. Nothing is saved until you press **Save** on the suggestion card, and you can edit it first. Everything it remembers is listed, editable and deletable under **Profile → Memory** (<kbd>⌘K</kbd> → "View assistant memory").

Memory and the conversation are stored in SQLite (`ai_memory`, `ai_messages`) keyed by a profile id (`default` today), so each profile will own its memory when multiple profiles arrive. "Reset profile" and "Reset everything" clear them, and Settings → Storage can clear them separately.

What leaves your machine: your messages plus the parts of your profile, CV text, jobs and memory the assistant needs for that answer go to the AI provider configured in Settings. Voluntary self-identification answers are not in the prompt; they are only read when an application question asks for them.

Internals: bridge code is in `bridge/assistant/` (`chat.mjs` turn loop, `tools.mjs`, `prompt.mjs`, `memory.mjs`, `llm.mjs`, `cv-text.mjs`), served from `POST /api/assistant/chat` (SSE) plus `/api/assistant/thread` and `/api/assistant/memory`. Server tools run on the bridge; navigation, form-filling and save-confirmations run in the UI (`src/lib/assistant-tools.ts`, `src/components/assistant/`) and their results are sent back to continue the turn.

### Apply mode

Press **Apply** on a job (or `a`) and the app switches to a focused view with no dock and no tabs: the application page fills the left side and an **assist rail** (resizable, collapsible) sits on the right. A thin top bar shows the job, progress (Open, Fill, Review, Submit), a full-screen toggle (desktop) and a button to hide the rail. `Esc` goes back to the pipeline.

The rail walks you through the form one field at a time (with **Prev / Next**), offers **Autofill from your profile** (shows how many empty fields it recognises; it never overwrites and never touches passwords), a **CV picker** (the attach button on file fields uses the CV you chose), saved answers for text questions, and an inline **Submit** confirmation. After submitting you can **Mark as applied** and jump to the **next job in your inbox**. The first time you open it a short tour explains each part.

How the page is shown depends on where you run the app:

- **Desktop app (Tauri, macOS): embedded browser.** The application page opens in a native webview *inside* the Herald window (WKWebView) on the left of Apply mode. Click, sign in or solve a CAPTCHA directly in it; ATS logins persist between sessions (macOS 14+). Needs no Chrome and no Obscura. Because a native webview always paints above HTML, overlays (dialogs, menus, guided tours) temporarily hide it.
- **Plain browser dev mode (`npm run dev:app`): bridge browser.** A real Chrome window placed beside the app (or the hidden Obscura browser) driven over CDP by the Node bridge. Use the checkbox on the left to switch to hidden Obscura (also the fallback if no Chrome-compatible browser is found). Chrome, Brave, Chromium, Edge or Arc is auto-detected; set `HERALD_BROWSER_BIN` to choose one. The window uses a dedicated profile under the data root (`apply-browser-profile`).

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
