//! Embedded apply webview.
//!
//! Hosts a native child webview (WKWebView on macOS) inside the main window so
//! the ATS application page can be shown, scripted and filled from the app.
//! The frontend drives it through the `apply_*` commands below; page scripts
//! run via the host's evaluate call, so page CSP cannot block them.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewBuilder,
    WebviewUrl,
};

const LABEL: &str = "apply-view";
/// Stable id so ATS logins persist across launches (macOS >= 14).
const PROFILE_ID: [u8; 16] = *b"projectx-apply01";
const EVAL_TIMEOUT: Duration = Duration::from_secs(20);

/// Id of the most recently opened apply webview. A stale panel (replaced by a
/// newer one) must not be able to close its successor's webview.
static CURRENT_VIEW: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Serialize)]
struct PageLoadPayload {
    url: String,
    finished: bool,
}

#[derive(Clone, Serialize)]
struct TitlePayload {
    title: String,
}

fn parse_http(url: &str) -> Result<Url, String> {
    let parsed: Url = url.parse().map_err(|e| format!("Invalid URL: {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(format!("Unsupported URL scheme: {other}")),
    }
}

fn rect(b: Bounds) -> Rect {
    Rect {
        position: LogicalPosition::new(b.x, b.y).into(),
        size: LogicalSize::new(b.width.max(1.0), b.height.max(1.0)).into(),
    }
}

fn close_existing(app: &AppHandle) {
    if let Some(wv) = app.get_webview(LABEL) {
        let _ = wv.close();
    }
}

/// Open (or replace) the embedded apply webview at `bounds` (logical pixels,
/// relative to the main window's content area). Returns a token for
/// `apply_close`.
#[tauri::command]
pub async fn apply_open(app: AppHandle, url: String, bounds: Bounds) -> Result<u64, String> {
    let target = parse_http(&url)?;
    close_existing(&app);
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let load_app = app.clone();
    let title_app = app.clone();
    let new_window_app = app.clone();

    let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(target))
        .profile_identifier(PROFILE_ID)
        .on_navigation(|u| matches!(u.scheme(), "http" | "https" | "about"))
        .on_page_load(move |_wv, payload| {
            let _ = load_app.emit(
                "apply://page-load",
                PageLoadPayload {
                    url: payload.url().to_string(),
                    finished: matches!(payload.event(), PageLoadEvent::Finished),
                },
            );
        })
        .on_document_title_changed(move |_wv, title| {
            let _ = title_app.emit("apply://title", TitlePayload { title });
        })
        // Many ATS open the form in a new tab: load it in this view instead.
        .on_new_window(move |url, _features| {
            if matches!(url.scheme(), "http" | "https") {
                if let Some(wv) = new_window_app.get_webview(LABEL) {
                    let _ = wv.navigate(url);
                }
            }
            NewWindowResponse::Deny
        });

    window
        .add_child(
            builder,
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.width.max(1.0), bounds.height.max(1.0)),
        )
        .map_err(|e| format!("Couldn't open the embedded browser: {e}"))?;
    Ok(CURRENT_VIEW.fetch_add(1, Ordering::SeqCst) + 1)
}

/// Reposition / resize the webview to follow its placeholder in the UI.
#[tauri::command]
pub async fn apply_set_bounds(app: AppHandle, bounds: Bounds) -> Result<(), String> {
    let wv = app
        .get_webview(LABEL)
        .ok_or_else(|| "No apply webview".to_string())?;
    wv.set_bounds(rect(bounds)).map_err(|e| e.to_string())
}

/// Show or hide the webview (a native overlay cannot sit under React modals).
#[tauri::command]
pub async fn apply_set_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    let Some(wv) = app.get_webview(LABEL) else {
        return Ok(());
    };
    if visible {
        wv.show().map_err(|e| e.to_string())
    } else {
        wv.hide().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn apply_navigate(app: AppHandle, url: String) -> Result<(), String> {
    let target = parse_http(&url)?;
    let wv = app
        .get_webview(LABEL)
        .ok_or_else(|| "No apply webview".to_string())?;
    wv.navigate(target).map_err(|e| e.to_string())
}

/// Current URL of the webview, if open.
#[tauri::command]
pub async fn apply_url(app: AppHandle) -> Result<Option<String>, String> {
    match app.get_webview(LABEL) {
        Some(wv) => wv.url().map(|u| Some(u.to_string())).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

/// Evaluate `script` in the page and return the JSON-serialized result.
///
/// The script must complete synchronously (a returned Promise is not awaited).
/// An empty string means the evaluation produced no value (error or mid-
/// navigation); callers wrap scripts so failures are reported explicitly.
#[tauri::command]
pub async fn apply_eval(app: AppHandle, script: String) -> Result<String, String> {
    let wv = app
        .get_webview(LABEL)
        .ok_or_else(|| "No apply webview".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let (tx, rx) = mpsc::channel();
        wv.eval_with_callback(script, move |result| {
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.recv_timeout(EVAL_TIMEOUT).map_err(|e| match e {
            // WKWebView drops scripts (and their callbacks) queued before the first
            // navigation commits; callers retry once the page has loaded.
            mpsc::RecvTimeoutError::Disconnected => "The page isn't ready yet".to_string(),
            mpsc::RecvTimeoutError::Timeout => "Timed out waiting for the page".to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Close the apply webview. With a `token`, only closes it if that token still
/// identifies the current webview (a newer one may have replaced it).
#[tauri::command]
pub async fn apply_close(app: AppHandle, token: Option<u64>) -> Result<(), String> {
    if let Some(t) = token {
        if t != CURRENT_VIEW.load(Ordering::SeqCst) {
            return Ok(());
        }
    }
    close_existing(&app);
    Ok(())
}
