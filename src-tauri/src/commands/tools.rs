//! Tauri commands for external tools: editors, Docker and environment checks.

use crate::paths::CmdResult;
use crate::services::tools::{self, DockerContainer, DockerStatus, EditorInfo, EnvironmentReport};
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub async fn editors_list() -> CmdResult<Vec<EditorInfo>> {
    tauri::async_runtime::spawn_blocking(tools::editors)
        .await
        .map_err(|error| format!("The editor check stopped unexpectedly: {error}"))
}

#[tauri::command]
pub async fn editor_open(state: State<'_, AppState>, editor_id: String) -> CmdResult<String> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || tools::open_in_editor(&root, &editor_id))
        .await
        .map_err(|error| format!("Opening the editor stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn docker_status() -> CmdResult<DockerStatus> {
    tauri::async_runtime::spawn_blocking(tools::docker_status)
        .await
        .map_err(|error| format!("The Docker check stopped unexpectedly: {error}"))
}

#[tauri::command]
pub async fn docker_containers() -> CmdResult<Vec<DockerContainer>> {
    tauri::async_runtime::spawn_blocking(tools::docker_containers)
        .await
        .map_err(|error| format!("Listing containers stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn docker_container_action(id: String, action: String) -> CmdResult<String> {
    tauri::async_runtime::spawn_blocking(move || tools::docker_container_action(&id, &action))
        .await
        .map_err(|error| format!("The container action stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn environment_report(state: State<'_, AppState>) -> CmdResult<EnvironmentReport> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || tools::environment(&root))
        .await
        .map_err(|error| format!("The environment check stopped unexpectedly: {error}"))
}
