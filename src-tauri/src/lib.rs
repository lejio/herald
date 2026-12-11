mod apply_webview;

use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::Manager;

struct BridgeProcess(Mutex<Option<Child>>);

fn bridge_script(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    // Dev: resource lives next to the Vite project (../bridge/server.mjs from src-tauri)
    let mut candidates = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("../bridge/server.mjs"));
        candidates.push(cwd.join("bridge/server.mjs"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("bridge/server.mjs"));
            candidates.push(dir.join("../bridge/server.mjs"));
            candidates.push(dir.join("../../bridge/server.mjs"));
        }
    }
    let _ = app;
    candidates.into_iter().find(|p| p.exists())
}

fn start_bridge(app: &tauri::AppHandle) {
    let Some(script) = bridge_script(app) else {
        eprintln!("Project X: bridge/server.mjs not found; start it with npm run bridge");
        return;
    };
    match Command::new("node")
        .arg(&script)
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .spawn()
    {
        Ok(child) => {
            if let Ok(mut slot) = app.state::<BridgeProcess>().0.lock() {
                *slot = Some(child);
            }
            eprintln!("Project X: started bridge at {}", script.display());
        }
        Err(err) => eprintln!("Project X: failed to start bridge: {err}"),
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
            // In `tauri:dev` we already launch the bridge via npm scripts.
            // Still attempt spawn when PROJECT_X_SPAWN_BRIDGE=1 (packaged runs).
            if std::env::var("PROJECT_X_SPAWN_BRIDGE").ok().as_deref() == Some("1") {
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
