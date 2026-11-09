use serde::Serialize;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub tauri_version: String,
    pub os: String,
    pub arch: String,
    pub runtime: String,
}

/// Save geometry, then quit through the app handle so the process, menu and
/// webview all shut down together. The frontend guards this with a save check.
#[tauri::command]
pub fn exit_app(app: AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        crate::window_state::save(&window);
    }
    app.exit(0);
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    let package = app.package_info();
    AppInfo {
        name: package.name.clone(),
        version: package.version.to_string(),
        tauri_version: tauri::VERSION.to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        runtime: "Tauri / system WebView".to_string(),
    }
}
