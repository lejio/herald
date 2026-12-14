# App updates (stub)

Project X is a Tauri app. Desktop auto-update is planned via `@tauri-apps/plugin-updater`.

## Not enabled in v0.1

- No signing keys checked in
- No `plugins.updater` block in `src-tauri/tauri.conf.json`
- Plugin dependency is installed in `package.json` for the next step only

## Enable later

1. `npm run tauri signer generate -w ~/.tauri/project-x.key`
2. Put the **public** key in `src-tauri/tauri.conf.json` under `plugins.updater.pubkey`
3. Host a static update manifest from GitHub Releases (or similar)
4. Register `tauri_plugin_updater::Builder::new().build()` in `src-tauri/src/lib.rs`
5. Call check/install from the UI on launch

Keep **career-ops** submodule updates separate (pin bump in `vendor/` — see [CAREER_OPS.md](./CAREER_OPS.md)). App updater ≠ scanner updater.
