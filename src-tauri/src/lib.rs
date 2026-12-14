mod apply_webview;

use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::Manager;

struct BridgeProcess(Mutex<Option<Child>>);

fn bridge_script(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    let mut candidates = Vec::new();

    // Packaged: resources/runtime/bridge/server.mjs (see scripts/prepare-bundle.mjs)
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("runtime/bridge/server.mjs"));
        candidates.push(resource_dir.join("resources/runtime/bridge/server.mjs"));
        candidates.push(resource_dir.join("bridge/server.mjs"));
    }

    // Dev: next to the Vite project
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("../bridge/server.mjs"));
        candidates.push(cwd.join("bridge/server.mjs"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("bridge/server.mjs"));
            candidates.push(dir.join("../bridge/server.mjs"));
            candidates.push(dir.join("../../bridge/server.mjs"));
            candidates.push(dir.join("../Resources/runtime/bridge/server.mjs"));
        }
    }

    candidates.into_iter().find(|p| p.exists())
}

fn should_spawn_bridge() -> bool {
    if let Ok(v) = std::env::var("HERALD_SPAWN_BRIDGE") {
        return v == "1";
    }
    if let Ok(v) = std::env::var("PROJECT_X_SPAWN_BRIDGE") {
        return v == "1";
    }
    // Packaged release builds spawn the bridge by default (needs `node` on PATH).
    !cfg!(debug_assertions)
}

fn start_bridge(app: &tauri::AppHandle) {
    let Some(script) = bridge_script(app) else {
        eprintln!("Herald: bridge/server.mjs not found; start it with npm run bridge");
        return;
    };
    let mut cmd = Command::new("node");
    cmd.arg(&script)
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());
    // Ensure Node can resolve deps when running from bundled resources.
    if let Some(parent) = script.parent().and_then(|p| p.parent()) {
        // runtime/ when script is runtime/bridge/server.mjs
        cmd.current_dir(parent);
        let node_path = parent.join("node_modules");
        if node_path.exists() {
            let existing = std::env::var("NODE_PATH").unwrap_or_default();
            let merged = if existing.is_empty() {
                node_path.display().to_string()
            } else {
                format!("{}{}{}", node_path.display(), std::path::MAIN_SEPARATOR, existing)
            };
            cmd.env("NODE_PATH", merged);
        }
    }
    match cmd.spawn() {
        Ok(child) => {
            if let Ok(mut slot) = app.state::<BridgeProcess>().0.lock() {
                *slot = Some(child);
            }
            eprintln!("Herald: started bridge at {}", script.display());
        }
        Err(err) => eprintln!("Herald: failed to start bridge (is Node.js installed?): {err}"),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(BridgeProcess(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            apply_webview::apply_open,
            apply_webview::apply_set_bounds,
            apply_webview::apply_set_visible,
            apply_webview::apply_navigate,
            apply_webview::apply_url,
            apply_webview::apply_eval,
            apply_webview::apply_close,
        ])
        .setup(|app| {
            if should_spawn_bridge() {
                start_bridge(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(state) = window.try_state::<BridgeProcess>() {
                    if let Ok(mut slot) = state.0.lock() {
                        if let Some(mut child) = slot.take() {
                            let _ = child.kill();
                        }
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
