//! Integration commands. Tokens never leave Rust: the frontend asks for a
//! status or a list of items, and the request is made here with the token
//! read from the OS keychain.

use crate::paths::CmdResult;
use crate::services::integrations;
use tauri::AppHandle;

fn jira_base(app: &AppHandle) -> String {
    crate::commands::settings::load(app)
        .integrations
        .jira_base_url
}

#[tauri::command]
pub async fn integration_status(
    app: AppHandle,
    kind: String,
) -> CmdResult<integrations::IntegrationStatus> {
    integrations::status(&app, &kind, &jira_base(&app)).await
}

#[tauri::command]
pub async fn integration_items(
    app: AppHandle,
    kind: String,
) -> CmdResult<Vec<integrations::IntegrationItem>> {
    integrations::items(&app, &kind, &jira_base(&app)).await
}

#[tauri::command]
pub async fn slack_post_message(app: AppHandle, channel: String, message: String) -> CmdResult<()> {
    integrations::slack_post(&app, &channel, &message).await
}
