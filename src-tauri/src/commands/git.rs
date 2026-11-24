//! Git commands exposed to the Source control panel.
//!
//! Local work (status, diffs, staging, commits) is synchronous and cheap. Push
//! and pull touch the network, so they run on a blocking thread and the UI can
//! keep painting while they work.

use crate::paths::CmdResult;
use crate::services::git::{self, GitBranches, GitStatus};
use crate::services::github::{self, GitHubItem, GitHubStatus};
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
pub fn git_delete_branch(
    state: State<'_, AppState>,
    branch: String,
    force: bool,
) -> CmdResult<String> {
    let root = state.require_root()?;
    git::delete_branch(&root, &branch, force)
}

#[tauri::command]
pub fn git_conflicts(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    let root = state.require_root()?;
    Ok(git::conflicts(&root))
}

#[tauri::command]
pub fn git_abort_operation(state: State<'_, AppState>) -> CmdResult<String> {
    let root = state.require_root()?;
    git::abort_operation(&root)
}

#[tauri::command]
pub fn git_stash_list(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    let root = state.require_root()?;
    Ok(git::stash_list(&root))
}

#[tauri::command]
pub fn git_stash_push(state: State<'_, AppState>, message: String) -> CmdResult<String> {
    let root = state.require_root()?;
    git::stash_push(&root, &message)
}

#[tauri::command]
pub fn git_stash_action(
    state: State<'_, AppState>,
    action: String,
    index: u32,
) -> CmdResult<String> {
    let root = state.require_root()?;
    git::stash_action(&root, &action, index)
}

#[tauri::command]
pub async fn git_fetch(state: State<'_, AppState>) -> CmdResult<String> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || git::fetch(&root))
        .await
        .map_err(|error| format!("The git task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn git_merge(state: State<'_, AppState>, branch: String) -> CmdResult<String> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || git::merge(&root, &branch))
        .await
        .map_err(|error| format!("The git task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn git_rebase(state: State<'_, AppState>, onto: String) -> CmdResult<String> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || git::rebase(&root, &onto))
        .await
        .map_err(|error| format!("The git task stopped unexpectedly: {error}"))?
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

#[tauri::command]
pub async fn github_status(state: State<'_, AppState>) -> CmdResult<GitHubStatus> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || github::status(&root))
        .await
        .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))
}

#[tauri::command]
pub async fn github_pull_requests(state: State<'_, AppState>) -> CmdResult<Vec<GitHubItem>> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || github::pull_requests(&root))
        .await
        .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn github_issues(state: State<'_, AppState>) -> CmdResult<Vec<GitHubItem>> {
    let root: PathBuf = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || github::issues(&root))
        .await
        .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn github_create_issue(
    state: State<'_, AppState>,
    title: String,
    body: String,
) -> CmdResult<String> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || github::create_issue(&root, &title, &body))
        .await
        .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn github_create_pull_request(
    state: State<'_, AppState>,
    title: String,
    body: String,
    base: Option<String>,
) -> CmdResult<String> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || {
        github::create_pull_request(&root, &title, &body, base.as_deref())
    })
    .await
    .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn github_comment_issue(
    state: State<'_, AppState>,
    number: u64,
    body: String,
) -> CmdResult<String> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || github::comment_issue(&root, number, &body))
        .await
        .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn github_comment_pull_request(
    state: State<'_, AppState>,
    number: u64,
    body: String,
) -> CmdResult<String> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || github::comment_pull_request(&root, number, &body))
        .await
        .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn github_review_pull_request(
    state: State<'_, AppState>,
    number: u64,
    approve: bool,
) -> CmdResult<String> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || {
        github::review_pull_request(&root, number, approve)
    })
    .await
    .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}

#[tauri::command]
pub async fn github_merge_pull_request(
    state: State<'_, AppState>,
    number: u64,
) -> CmdResult<String> {
    let root = state.require_root()?;
    tauri::async_runtime::spawn_blocking(move || github::merge_pull_request(&root, number))
        .await
        .map_err(|error| format!("The GitHub task stopped unexpectedly: {error}"))?
}
