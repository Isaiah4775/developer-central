use crate::commands::project::ProjectInfo;
use crate::paths::CmdResult;
use crate::services::remote::RemoteMount;
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteProfile {
    pub id: String,
    pub name: String,
    pub host: String,
    pub user: String,
    pub port: u16,
    pub path: String,
}

#[tauri::command]
pub fn remote_connect(
    app: AppHandle,
    state: State<'_, AppState>,
    profile: RemoteProfile,
) -> CmdResult<ProjectInfo> {
    let mount = RemoteMount::mount(&profile.host, &profile.user, profile.port, &profile.path)?;
    let root = state.set_remote_mount(mount)?;
    let project = ProjectInfo {
        name: profile
            .name
            .trim()
            .strip_prefix('/')
            .unwrap_or(profile.name.trim())
            .to_string(),
        path: root.to_string_lossy().into_owned(),
    };
    crate::commands::settings::remember_project(&app, std::path::Path::new(&project.path));
    Ok(project)
}

#[tauri::command]
pub fn remote_disconnect(state: State<'_, AppState>) {
    state.disconnect_remote();
}

#[tauri::command]
pub fn remote_connected(state: State<'_, AppState>) -> bool {
    state.root().is_some()
}
