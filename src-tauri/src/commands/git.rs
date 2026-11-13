//! Git commands exposed to the Source control panel.
//!
//! Local work (status, diffs, staging, commits) is synchronous and cheap. Push
//! and pull touch the network, so they run on a blocking thread and the UI can
//! keep painting while they work.

use crate::paths::CmdResult;
use crate::services::git::{self, GitBranches, GitStatus};
use crate::state::AppState;
use std::path::PathBuf;
use tauri::State;

#[tauri::command]
pub fn git_status_full(state: State<'_, AppState>) -> CmdResult<GitStatus> {
    let root = state.require_root()?;
    Ok(git::status(&root))
}

#[tauri::command]
pub fn git_branches(state: State<'_, AppState>) -> CmdResult<GitBranches> {
    let root = state.require_root()?;
    Ok(git::branches(&root))
}

#[tauri::command]
pub fn git_file_diff(state: State<'_, AppState>, path: String, staged: bool) -> CmdResult<String> {
    let root = state.require_root()?;
    git::file_diff(&root, &path, staged)
}

#[tauri::command]
pub fn git_stage(state: State<'_, AppState>, paths: Vec<String>) -> CmdResult<String> {
    let root = state.require_root()?;
    git::stage(&root, &paths)
}

#[tauri::command]
pub fn git_unstage(state: State<'_, AppState>, paths: Vec<String>) -> CmdResult<String> {
    let root = state.require_root()?;
    git::unstage(&root, &paths)
}

#[tauri::command]
pub fn git_discard(
    state: State<'_, AppState>,
    paths: Vec<String>,
    untracked: bool,
) -> CmdResult<String> {
    let root = state.require_root()?;
    git::discard(&root, &paths, untracked)
}

#[tauri::command]
pub fn git_commit(state: State<'_, AppState>, message: String) -> CmdResult<String> {
    let root = state.require_root()?;
    git::commit(&root, &message)
}

#[tauri::command]
pub fn git_checkout(state: State<'_, AppState>, branch: String) -> CmdResult<String> {
    let root = state.require_root()?;
    git::checkout(&root, &branch)
}

#[tauri::command]
pub fn git_create_branch(state: State<'_, AppState>, branch: String) -> CmdResult<String> {
    let root = state.require_root()?;
    git::create_branch(&root, &branch)
}

#[tauri::command]
pub async fn git_push(state: State<'_, AppState>) -> CmdResult<String> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || git::push(&root))
        .await
        .map_err(|error| format!("The git task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn git_pull(state: State<'_, AppState>) -> CmdResult<String> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || git::pull(&root))
        .await
        .map_err(|error| format!("The git task stopped unexpectedly: {error}"))?
}
