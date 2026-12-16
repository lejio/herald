use std::{process::Command, sync::Mutex, thread, time::Duration};
use tauri::{
    AppHandle, Emitter, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
};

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

#[derive(serde::Deserialize)]
struct MenuStatus {
    inbox: u64,
    ready: u64,
}

pub fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn setup(app: &AppHandle, background_available: Option<bool>) -> tauri::Result<()> {
    let inbox = MenuItem::with_id(app, "inbox", "Open Inbox", true, None::<&str>)?;
    let focused = MenuItem::with_id(app, "focused-apply", "Focused Apply", false, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "Open Herald", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Herald", true, None::<&str>)?;
    let divider = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&inbox, &focused, &divider, &open, &quit])?;
    if background_available == Some(false) {
        menu.insert(
            &MenuItem::new(app, "Background scans unavailable", false, None::<&str>)?,
            2,
        )?;
    }

    let mut builder = TrayIconBuilder::with_id("herald-menu")
        .menu(&menu)
        .title("Herald")
        .on_menu_event(|app, event| {
            let action = match event.id().as_ref() {
                "inbox" => MenuAction::Inbox,
                "focused-apply" => MenuAction::FocusedApply,
                "open" => return show_main(app),
                "quit" => return app.exit(0),
                _ => return,
            };
            show_main(app);
            if let Ok(mut pending) = app.state::<PendingAction>().0.lock() {
                *pending = Some(action);
            }
            let _ = app.emit_to("main", "menu-bar-action", ());
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    let tray = builder.build(app)?;

    let port = ["HERALD_BRIDGE_PORT", "PROJECT_X_BRIDGE_PORT"]
        .iter()
        .find_map(|name| std::env::var(name).ok()?.trim().parse::<u16>().ok())
        .unwrap_or(1470);
    let url = format!("http://127.0.0.1:{port}/api/menu-bar");
    thread::spawn(move || {
        let mut previous = (None, 0);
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
            let counts = match status {
                Some(status) => (Some(status.inbox), status.ready),
                None => (None, 0),
            };
            if previous != counts {
                let (inbox_count, ready) = counts;
                let title = inbox_count.map_or_else(|| "Herald".into(), |n| n.to_string());
                let inbox_label = inbox_count
                    .map_or_else(|| "Open Inbox".into(), |n| format!("Open Inbox ({n})"));
                let _ = tray.set_title(Some(title));
                let _ = inbox.set_text(inbox_label);
                let _ = focused.set_text(if ready > 0 {
                    format!("Focused Apply ({ready})")
                } else {
                    "Focused Apply".into()
                });
                let _ = focused.set_enabled(ready > 0);
                previous = counts;
            }
            thread::sleep(Duration::from_secs(10));
        }
    });
    Ok(())
}
