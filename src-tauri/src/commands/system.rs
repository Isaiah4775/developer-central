use serde::Serialize;
use std::path::Path;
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateResult {
    pub updated: bool,
    pub message: String,
    pub output: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_shows_a_three_digit_bug_fix_counter() {
        assert_eq!(display_version(1, 0, 0), "1.0.000");
        assert_eq!(display_version(1, 2, 34), "1.2.034");
        assert_eq!(display_version(1, 0, 1234), "1.0.1234");
    }
}

/// Save geometry, then quit through the app handle so the process, menu and
/// webview all shut down together. The frontend guards this with a save check.
/// major.minor.NNN, where NNN is the zero-padded bug-fix counter. The leading
/// zeros are display only, since semver does not allow them.
fn display_version(major: u64, minor: u64, patch: u64) -> String {
    format!("{major}.{minor}.{patch:03}")
}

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
    let config = app.config();
    let name = config
        .product_name
        .clone()
        .unwrap_or_else(|| package.name.clone());
    let version = display_version(
        package.version.major,
        package.version.minor,
        package.version.patch,
    );
    AppInfo {
        name,
        version,
        tauri_version: tauri::VERSION.to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        runtime: "Tauri / system WebView".to_string(),
    }
}

#[tauri::command]
pub async fn update_app(
    app: AppHandle,
    path: Option<String>,
    ghostty_mirror_url: Option<String>,
) -> Result<UpdateResult, String> {
    let managed_checkout = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("Could not locate application data directory: {error}"))?
        .join("developer-central-source");
    tauri::async_runtime::spawn_blocking(move || {
        crate::services::updater::update(
            path.as_deref().map(Path::new),
            &managed_checkout,
            ghostty_mirror_url.as_deref(),
        )
        .map(|result| UpdateResult {
            updated: result.updated,
            message: result.message,
            output: result.output,
        })
    })
    .await
    .map_err(|error| format!("Update task failed: {error}"))?
}
