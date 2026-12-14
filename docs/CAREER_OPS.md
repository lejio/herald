# Career Ops dependency

Herald wraps the upstream [career-ops](https://github.com/career-ops-hq/career-ops) scanner as a **whole-package** git submodule. File-level submodules are not used — scans need most of `providers/` + `lib/`.

## Layout

| Path | Role |
|------|------|
| `vendor/career-ops` | Git submodule (pinned engine) |
| `vendor/CAREER_OPS_PINNED_COMMIT.txt` | Recorded pin SHA |
| `vendor/career-ops-overlay/` | PX patches / `px-fit` mode (source of truth) |
| `../herald-data` | User data (SQLite, exported YAML/TSV) |
| `../career-ops-ref` | Legacy sibling clone — used only if the submodule is missing |

Override the engine path with `CAREER_OPS_CODE_ROOT`.

## First-time setup

```bash
git submodule update --init --depth 1 vendor/career-ops
# or one shot:
npm run setup:career-ops
```

`setup:career-ops` checks out the pin, runs `npm install` inside the submodule, and applies the overlay (`npm run sync:career-ops`).

Optional disk trim (keeps scanners; drops docs/tests/most of `web/`):

```bash
npm run setup:career-ops -- --sparse
# or later:
npm run sparse:career-ops
```

## Environment

| Variable | Default | Purpose |
|----------|---------|---------|
| `CAREER_OPS_CODE_ROOT` | `vendor/career-ops` (else `../career-ops-ref`) | Scanner checkout |
| `CAREER_OPS_ROOT` / `HERALD_DATA` / `PROJECT_X_DATA` | `../herald-data` | User data |
| `HERALD_OBSCURA_BIN` / `PROJECT_X_OBSCURA_BIN` | `../career-ops-tools/.../obscura` | Obscura binary (separate from submodule) |

## Bump the pin

1. Pick a career-ops commit SHA.
2. ```bash
   cd vendor/career-ops
   git fetch origin <sha>
   git checkout --detach <sha>
   cd ../..
   echo '<sha>' > vendor/CAREER_OPS_PINNED_COMMIT.txt
   npm run sync:career-ops
   ```
3. Smoke checklist:
   - [ ] `npm run test:bridge` (includes px-fit prompt tests)
   - [ ] Portal seed import (`npm run import:portals` or UI Import seed)
   - [ ] Short portals or ATS scan from Find jobs
   - [ ] Open a job → fetch JD
   - [ ] Evaluate one inbox job (Codex or ChatGPT)
4. Commit `.gitmodules` gitlink + `vendor/CAREER_OPS_PINNED_COMMIT.txt` (and overlay changes if any).

App auto-update (Tauri) is separate from this pin — see [UPDATER.md](./UPDATER.md).

## Overlay edits

Edit files under `vendor/career-ops-overlay/`, then `npm run sync:career-ops`. See that folder’s README. Prefer overlay over dirty edits inside the submodule.

After sync, `git status` inside `vendor/career-ops` will show modified/untracked overlay files (`modes/px-fit.md`, `openai-eval.mjs`, …). That is expected — **do not commit them to upstream**. Only the submodule **gitlink** (pin SHA) belongs in the Herald commit. Bridge resolve also prefers the overlay at runtime, so evaluate works even before sync.

## Legacy sibling

If `vendor/career-ops/scan.mjs` is missing, `codeRoot()` falls back to `../career-ops-ref`. Prefer the submodule for new clones.
