use std::{process::Command, sync::Mutex, thread, time::Duration};
use tauri::{
    ActivationPolicy, AppHandle, Emitter, Manager, WebviewWindowBuilder,
    menu::{CheckMenuItem, Menu, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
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
    scanners: Vec<ScannerStatus>,
    running: Vec<ActivityStatus>,
    recent: Vec<ActivityStatus>,
}

#[derive(PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScannerStatus {
    scan_type: String,
    label: String,
    running: bool,
    last_run: String,
    result: String,
    schedules: Vec<ScheduleStatus>,
}

#[derive(PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ScheduleStatus {
    id: u64,
    name: String,
    enabled: bool,
    last_run: String,
    result: String,
    next_run: String,
}

#[derive(PartialEq, serde::Deserialize)]
struct ActivityStatus {
    title: String,
    detail: String,
}

pub fn show_main(app: &AppHandle) -> tauri::Result<()> {
    app.set_activation_policy(ActivationPolicy::Regular)?;
    let window = match app.get_webview_window("main") {
        Some(window) => window,
        None => {
            let config = app
                .config()
                .app
                .windows
                .iter()
                .find(|w| w.label == "main")
                .ok_or(tauri::Error::WindowNotFound)?;
            WebviewWindowBuilder::from_config(app, config)?.build()?
        }
    };
    window.show()?;
    window.unminimize()?;
    window.set_focus()
}

pub fn quit_desktop(app: &AppHandle) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window("main") {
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

fn label(text: &str) -> String {
    // Native menus interpret ampersands as mnemonics. Keep logs on one line.
    let cleaned = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut short: String = cleaned.chars().take(180).collect();
    if cleaned.chars().count() > 180 {
        short.push('…');
    }
    short.replace('&', "&&")
}

fn detail(app: &AppHandle, text: &str) -> tauri::Result<MenuItem<tauri::Wry>> {
    MenuItem::new(app, label(text), false, None::<&str>)
}

fn populate_scans(
    app: &AppHandle,
    menu: &Submenu<tauri::Wry>,
    status: &MenuStatus,
) -> tauri::Result<()> {
    for item in menu.items()? {
        menu.remove(&item)?;
    }
    for scanner in &status.scanners {
        let title = format!(
            "{}{}",
            scanner.label,
            if scanner.running { " · Running" } else { "" }
        );
        let scan = Submenu::new(app, label(&title), true)?;
        scan.append(&detail(app, &scanner.last_run)?)?;
        scan.append(&detail(app, &scanner.result)?)?;
        if scanner.schedules.is_empty() {
            scan.append(&detail(app, "Next run: Not scheduled")?)?;
            scan.append(&CheckMenuItem::with_id(
                app,
                format!("daily:{}", scanner.scan_type),
                "Enable daily scans (every 24 hours)",
                true,
                false,
                None::<&str>,
            )?)?;
        } else {
            for schedule in &scanner.schedules {
                scan.append(&PredefinedMenuItem::separator(app)?)?;
                scan.append(&CheckMenuItem::with_id(
                    app,
                    format!("schedule:{}:{}", schedule.id, !schedule.enabled),
                    label(&schedule.name),
                    true,
                    schedule.enabled,
                    None::<&str>,
                )?)?;
                scan.append(&detail(app, &schedule.last_run)?)?;
                scan.append(&detail(app, &schedule.result)?)?;
                scan.append(&detail(app, &schedule.next_run)?)?;
            }
        }
        menu.append(&scan)?;
    }
    if status.scanners.is_empty() {
        menu.append(&detail(app, "No scanners available")?)?;
    }
    Ok(())
}

fn populate_activity(
    app: &AppHandle,
    menu: &Submenu<tauri::Wry>,
    status: &MenuStatus,
) -> tauri::Result<()> {
    for item in menu.items()? {
        menu.remove(&item)?;
    }
    menu.append(&detail(app, "Current activity")?)?;
    if status.running.is_empty() {
        menu.append(&detail(app, "Nothing running")?)?;
    }
    for activity in &status.running {
        let item = Submenu::new(app, label(&activity.title), true)?;
        item.append(&detail(app, &activity.detail)?)?;
        menu.append(&item)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&detail(app, "Recent activity")?)?;
    if status.recent.is_empty() {
        menu.append(&detail(app, "No recent activity")?)?;
    }
    for activity in &status.recent {
        let item = Submenu::new(app, label(&activity.title), true)?;
        item.append(&detail(app, &activity.detail)?)?;
        menu.append(&item)?;
    }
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

pub fn setup(app: &AppHandle, background_available: Option<bool>) -> tauri::Result<()> {
    let header = detail(app, "Connecting to scanners…")?;
    let scans = Submenu::new(app, "Scans", false)?;
    let activity = Submenu::new(app, "Activity", false)?;
    let inbox = MenuItem::with_id(app, "inbox", "Open Inbox", true, None::<&str>)?;
    let focused = MenuItem::with_id(app, "focused-apply", "Focused Apply", false, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Herald", true, None::<&str>)?;
    let quit = MenuItem::with_id(
        app,
        "quit-all",
        "Quit Herald and Stop Scans",
        true,
        None::<&str>,
    )?;
    let divider = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &header, &scans, &activity, &divider, &focused, &inbox, &open, &quit,
        ],
    )?;
    if background_available == Some(false) {
        menu.insert(&detail(app, "Background scans unavailable")?, 1)?;
    }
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
            if id.starts_with("schedule:") || id.starts_with("daily:") {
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
    let app = app.clone();
    thread::spawn(move || {
        let mut previous: Option<MenuStatus> = None;
        let mut next_poll = std::time::Instant::now();
        let mut frame = 0;
        let mut toggle_error = false;
        let mut force_refresh = true;
        loop {
            // Keep mutations off the main thread and apply them in click order.
            if let Ok(action) = receive.recv_timeout(Duration::from_millis(150)) {
                let parts: Vec<_> = action.split(':').collect();
                let result = match parts.as_slice() {
                    ["schedule", id, enabled] => request(
                        &format!("{base}/api/schedules/{id}/enabled"),
                        Some(("PATCH", &format!("{{\"enabled\":{enabled}}}"))),
                    ),
                    ["daily", scan_type] => request(
                        &format!("{base}/api/menu-bar/scanners/{scan_type}/daily"),
                        Some(("POST", "{}")),
                    ),
                    _ => continue,
                };
                toggle_error = result.is_err();
                if let Err(err) = result {
                    eprintln!("Herald: schedule toggle failed: {err}");
                }
                // Force a refresh, including rollback of the native checked state on failure.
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
                        if let Err(err) = populate_scans(&app, &scans, status)
                            .and_then(|_| populate_activity(&app, &activity, status))
                        {
                            eprintln!("Herald: could not refresh menu: {err}");
                        }
                    }
                    let _ = scans.set_enabled(status.is_some());
                    let _ = activity.set_enabled(status.is_some());
                    previous = status;
                }
                next_poll = std::time::Instant::now() + Duration::from_secs(2);
            }
            let spinner = ["◐", "◓", "◑", "◒"][frame % 4];
            frame += 1;
            let (title, text) = match &previous {
                Some(s) if s.scanning => (
                    format!("{spinner} Herald {}", s.ready),
                    format!("{spinner} Scanner running…"),
                ),
                Some(s) => (format!("Herald {}", s.ready), "Scanners idle".into()),
                None => (
                    "Herald".into(),
                    "Scanner service unavailable · Reconnecting…".into(),
                ),
            };
            let _ = tray.set_title(Some(title));
            let _ = header.set_text(if toggle_error {
                "Couldn’t update schedule · Please retry".into()
            } else {
                text
            });
        }
    });
    Ok(())
}
