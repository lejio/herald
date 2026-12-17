use std::{process::Command, sync::Mutex, thread, time::Duration};
use tauri::{
    menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem},
    tray::TrayIconBuilder,
    ActivationPolicy, AppHandle, Emitter, Manager, WebviewWindowBuilder,
};

pub const DESKTOP_QUIT: &str = "quit-desktop";

#[derive(Clone, Copy, serde::Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum MenuAction {
    Inbox,
    FocusedApply,
}

#[derive(Default)]
pub struct PendingAction(Mutex<Option<MenuAction>>);

#[tauri::command]
pub fn take_menu_bar_action(state: tauri::State<'_, PendingAction>) -> Option<MenuAction> {
    state.0.lock().ok()?.take()
}

#[derive(PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct MenuStatus {
    inbox: u64,
    ready: u64,
    scanning: bool,
    scans_paused: bool,
}

/// Focused Apply hosts a child webview in `main`. Tauri then stops treating
/// that window as a `WebviewWindow`, so `get_webview_window("main")` returns
/// `None` even though the window and its `main` webview are still registered.
fn main_window(app: &AppHandle) -> Option<tauri::Window> {
    app.get_window("main")
}

pub fn show_main(app: &AppHandle) -> tauri::Result<()> {
    app.set_activation_policy(ActivationPolicy::Regular)?;
    let window = match main_window(app) {
        Some(window) => window,
        None => {
            let config = app
                .config()
                .app
                .windows
                .iter()
                .find(|w| w.label == "main")
                .ok_or(tauri::Error::WindowNotFound)?;
            match WebviewWindowBuilder::from_config(app, config)?.build() {
                Ok(_) => {}
                Err(err) => {
                    if main_window(app).is_none() {
                        return Err(err);
                    }
                }
            }
            main_window(app).ok_or(tauri::Error::WindowNotFound)?
        }
    };
    window.show()?;
    window.unminimize()?;
    window.set_focus()
}

pub fn quit_desktop(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = main_window(app) {
        window.destroy()?;
    }
    app.set_activation_policy(ActivationPolicy::Accessory)
}

fn replace_desktop_quit(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    // Tauri's macOS default app submenu ends with the native Quit item.
    let menu = app.menu().ok_or("Missing macOS application menu")?;
    let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() else {
        return Err("Missing Herald application submenu".into());
    };
    let quit = MenuItem::with_id(app, DESKTOP_QUIT, "Quit Herald", true, Some("CmdOrCtrl+Q"))?;
    let old_quit = app_menu
        .items()?
        .len()
        .checked_sub(1)
        .ok_or("Missing native Quit item")?;
    app_menu.insert(&quit, old_quit)?;
    app_menu.remove_at(old_quit + 1)?;
    Ok(())
}

fn request(url: &str, mutation: Option<(&str, &str)>) -> Result<Vec<u8>, String> {
    let mut command = Command::new("/usr/bin/curl");
    command.args([
        "--disable",
        "--silent",
        "--show-error",
        "--fail",
        "--noproxy",
        "*",
        "--max-time",
        "2",
    ]);
    if let Some((method, body)) = mutation {
        command.args([
            "--request",
            method,
            "--header",
            "Content-Type: application/json",
            "--data",
            body,
        ]);
    }
    let output = command.arg(url).output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).into_owned());
    }
    Ok(output.stdout)
}

pub fn setup(app: &AppHandle, _background_available: Option<bool>) -> tauri::Result<()> {
    let inbox = MenuItem::with_id(app, "inbox", "Open Inbox", true, None::<&str>)?;
    let focused = MenuItem::with_id(app, "focused-apply", "Focused Apply", false, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause-scans", "Pause scans", true, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Herald", true, None::<&str>)?;
    let quit = MenuItem::with_id(
        app,
        "quit-all",
        "Quit Herald and Stop Scans",
        true,
        None::<&str>,
    )?;
    let divider = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&focused, &inbox, &pause, &divider, &open, &quit])?;
    let port = ["HERALD_BRIDGE_PORT", "PROJECT_X_BRIDGE_PORT"]
        .iter()
        .find_map(|name| std::env::var(name).ok()?.trim().parse::<u16>().ok())
        .unwrap_or(1470);
    let base = format!("http://127.0.0.1:{port}");
    let (send, receive) = std::sync::mpsc::channel::<String>();
    let quit_item = quit.clone();
    let tray = TrayIconBuilder::with_id("herald-menu")
        .menu(&menu)
        .title("Herald")
        .on_menu_event(move |app, event| {
            let id = event.id().as_ref();
            if id == "pause-scans" {
                let _ = send.send(id.to_string());
                return;
            }
            let action = match id {
                "inbox" => Some(MenuAction::Inbox),
                "focused-apply" => Some(MenuAction::FocusedApply),
                "open" => None,
                "quit-all" => {
                    let app = app.clone();
                    let quit_item = quit_item.clone();
                    let _ = quit_item.set_enabled(false);
                    thread::spawn(move || {
                        match (!cfg!(debug_assertions))
                            .then(super::background_service::stop)
                            .transpose()
                        {
                            Ok(_) => app.exit(0),
                            Err(err) => {
                                eprintln!("Herald: could not stop the background service: {err}");
                                let _ = quit_item.set_text("Couldn’t stop scans · Retry Quit");
                                let _ = quit_item.set_enabled(true);
                            }
                        }
                    });
                    return;
                }
                _ => return,
            };
            if let Err(err) = show_main(app) {
                eprintln!("Herald: could not open the desktop window: {err}");
                return;
            }
            if let Some(action) = action {
                if let Ok(mut pending) = app.state::<PendingAction>().0.lock() {
                    *pending = Some(action);
                }
                let _ = app.emit_to("main", "menu-bar-action", ());
            }
        })
        .build(app)?;
    if let Err(err) = replace_desktop_quit(app) {
        eprintln!("Herald: could not set up desktop quit: {err}");
    }
    thread::spawn(move || {
        let mut previous: Option<MenuStatus> = None;
        let mut next_poll = std::time::Instant::now();
        let mut frame = 0;
        let mut toggle_error = false;
        let mut force_refresh = true;
        loop {
            // Keep mutations off the main thread and apply them in click order.
            if receive.recv_timeout(Duration::from_millis(150)).is_ok() {
                let paused = previous.as_ref().is_some_and(|s| s.scans_paused);
                let result = request(
                    &format!("{base}/api/schedules/pause"),
                    Some((
                        "PATCH",
                        if paused {
                            "{\"paused\":false}"
                        } else {
                            "{\"paused\":true}"
                        },
                    )),
                );
                toggle_error = result.is_err();
                if let Err(err) = result {
                    eprintln!("Herald: scheduled scan pause failed: {err}");
                }
                // Refresh the label from the bridge after the update.
                force_refresh = true;
                next_poll = std::time::Instant::now();
            }
            if std::time::Instant::now() >= next_poll {
                let status = request(&format!("{base}/api/menu-bar"), None)
                    .ok()
                    .and_then(|bytes| serde_json::from_slice::<MenuStatus>(&bytes).ok());
                if force_refresh || status != previous {
                    force_refresh = false;
                    let ready = status.as_ref().map_or(0, |s| s.ready);
                    let _ = inbox.set_text(
                        status
                            .as_ref()
                            .map_or("Open Inbox".into(), |s| format!("Open Inbox ({})", s.inbox)),
                    );
                    let _ = focused.set_text(if ready > 0 {
                        format!("Focused Apply ({ready})")
                    } else {
                        "Focused Apply".into()
                    });
                    let _ = focused.set_enabled(ready > 0);
                    if let Some(status) = &status {
                        let _ = pause.set_text(if status.scans_paused {
                            "Continue scans"
                        } else {
                            "Pause scans"
                        });
                    }
                    previous = status;
                }
                next_poll = std::time::Instant::now() + Duration::from_secs(2);
            }
            let spinner = ["◐", "◓", "◑", "◒"][frame % 4];
            frame += 1;
            let title = match &previous {
                Some(s) if s.scanning => format!("{spinner} Herald {}", s.ready),
                Some(s) => format!("Herald {}", s.ready),
                None => "Herald".into(),
            };
            let _ = tray.set_title(Some(if toggle_error {
                "Herald · Schedule update failed".into()
            } else {
                title
            }));
        }
    });
    Ok(())
}
