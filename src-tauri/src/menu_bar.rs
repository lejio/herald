use std::{process::Command, sync::Mutex, thread, time::Duration};
use tauri::{
    ActivationPolicy, AppHandle, Emitter, Manager, WebviewWindowBuilder,
    menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem},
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
struct MenuStatus {
    inbox: u64,
    ready: u64,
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

pub fn setup(app: &AppHandle, background_available: Option<bool>) -> tauri::Result<()> {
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
    let menu = Menu::with_items(app, &[&focused, &inbox, &divider, &open, &quit])?;
    if background_available == Some(false) {
        menu.insert(
            &MenuItem::new(app, "Background scans unavailable", false, None::<&str>)?,
            2,
        )?;
    }

    let quit_item = quit.clone();
    let tray = TrayIconBuilder::with_id("herald-menu")
        .menu(&menu)
        .title("Herald")
        .on_menu_event(move |app, event| {
            let action = match event.id().as_ref() {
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

    let port = ["HERALD_BRIDGE_PORT", "PROJECT_X_BRIDGE_PORT"]
        .iter()
        .find_map(|name| std::env::var(name).ok()?.trim().parse::<u16>().ok())
        .unwrap_or(1470);
    let url = format!("http://127.0.0.1:{port}/api/menu-bar");
    thread::spawn(move || {
        let mut previous = None;
        loop {
            let status = Command::new("/usr/bin/curl")
                .args([
                    "--disable",
                    "--silent",
                    "--fail",
                    "--noproxy",
                    "*",
                    "--max-time",
                    "2",
                    &url,
                ])
                .output()
                .ok()
                .filter(|output| output.status.success())
                .and_then(|output| serde_json::from_slice::<MenuStatus>(&output.stdout).ok());
            if previous != status {
                let (title, inbox_label, ready) = match &status {
                    Some(status) => (
                        format!("Herald {}", status.ready),
                        format!("Open Inbox ({})", status.inbox),
                        status.ready,
                    ),
                    None => ("Herald".into(), "Open Inbox".into(), 0),
                };
                let _ = tray.set_title(Some(title));
                let _ = inbox.set_text(inbox_label);
                let _ = focused.set_text(if ready > 0 {
                    format!("Focused Apply ({ready})")
                } else {
                    "Focused Apply".into()
                });
                let _ = focused.set_enabled(ready > 0);
                previous = status;
            }
            thread::sleep(Duration::from_secs(10));
        }
    });
    Ok(())
}
