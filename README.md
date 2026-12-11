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
| `PROJECT_X_OBSCURA_BIN` | `../career-ops-tools/obscura-v0.2.6/obscura` (or `CAREER_OPS_OBSCURA_BIN`) | Obscura binary for reverse-ATS **Liveness** and future apply automation |

### Obscura CDP liveness (reverse ATS)

Find jobs → **Reverse ATS discovery** can verify matches with Obscura instead of Playwright:

1. Install a **render + stealth** Obscura build that supports `obscura serve` (the no-render archive used for fetch-only extraction is not enough for CDP).
2. Point `PROJECT_X_OBSCURA_BIN` at that binary (and keep `obscura-worker` beside it).
3. Enable **Liveness (Obscura)** on the Find jobs form.

Project X starts `obscura serve --stealth` on a loopback port (anonymous: no `--storage-dir`), connects via `puppeteer-core`, and checks each match in a fresh browser context before writing the inbox.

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
Not included: apply automation, CV, Compass, AI explore, ATS source picker, history-seeds / resume for reverse ATS.
