mod ai;
mod commands;
mod migrate;
mod paths;
mod services;
mod state;
mod window_state;

use state::AppState;
use tauri::menu::{AboutMetadata, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Emitter, Manager};

/// Native menu.
///
/// Undo/redo are deliberately absent so CodeMirror keeps `Cmd+Z` for its own
/// history, and Quit is a custom item that asks the frontend first, so unsaved
/// work is never discarded without confirmation.
fn build_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<Menu<R>> {
    let about = PredefinedMenuItem::about(
        app,
        Some("About Developer Central"),
        Some(AboutMetadata {
            name: Some("Developer Central".into()),
            version: Some(env!("CARGO_PKG_VERSION").into()),
            comments: Some("A local-first desktop workspace for developers.".into()),
            ..Default::default()
        }),
    )?;
    let settings = MenuItem::with_id(app, "app:settings", "Settings…", true, Some("CmdOrCtrl+,"))?;
    let quit = MenuItem::with_id(
        app,
        "app:quit",
        "Quit Developer Central",
        true,
        Some("CmdOrCtrl+Q"),
    )?;

    let app_menu = Submenu::with_items(
        app,
        "Developer Central",
        true,
        &[
            &about,
            &PredefinedMenuItem::separator(app)?,
            &settings,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &quit,
        ],
    )?;

    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;

    Menu::with_items(app, &[&app_menu, &edit_menu])
}

pub fn run() {
    // Before any webview exists: the migration moves the data directory the
    // webview would otherwise create empty.
    migrate::run();
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new())
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                window_state::restore(&window);
            }
            Ok(())
        })
        .menu(build_menu)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "app:settings" => {
                let _ = app.emit("app://open-settings", ());
            }
            "app:quit" => {
                let _ = app.emit("app://quit-requested", ());
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            commands::project::open_project,
            commands::project::close_project,
            commands::project::current_project,
            commands::remote::remote_connect,
            commands::remote::remote_disconnect,
            commands::remote::remote_connected,
            commands::project::list_directory,
            commands::project::search_files,
            commands::project::search_project,
            commands::project::project_snapshot,
            commands::project::git_status,
            commands::diagnostics::diagnose_project,
            commands::format::format_file,
            commands::git::git_status_full,
            commands::git::git_branches,
            commands::git::git_file_diff,
            commands::git::git_stage,
            commands::git::git_unstage,
            commands::git::git_discard,
            commands::git::git_commit,
            commands::git::git_checkout,
            commands::git::git_create_branch,
            commands::git::git_push,
            commands::git::git_pull,
            commands::git::git_delete_branch,
            commands::git::git_conflicts,
            commands::git::git_abort_operation,
            commands::git::git_stash_list,
            commands::git::git_stash_push,
            commands::git::git_stash_action,
            commands::git::git_fetch,
            commands::git::git_merge,
            commands::git::git_rebase,
            commands::git::github_status,
            commands::git::github_pull_requests,
            commands::git::github_issues,
            commands::git::github_create_issue,
            commands::git::github_create_pull_request,
            commands::git::github_comment_issue,
            commands::git::github_comment_pull_request,
            commands::git::github_review_pull_request,
            commands::git::github_merge_pull_request,
            commands::tools::editors_list,
            commands::tools::editor_open,
            commands::tools::docker_status,
            commands::tools::docker_containers,
            commands::tools::docker_container_action,
            commands::tools::environment_report,
            commands::filesystem::read_text_file,
            commands::filesystem::write_text_file,
            commands::filesystem::create_file,
            commands::filesystem::create_directory,
            commands::filesystem::rename_entry,
            commands::filesystem::delete_entry,
            commands::terminal::run_command,
            commands::terminal::write_terminal_input,
            commands::terminal::terminate_terminal,
            commands::terminal::terminal_start,
            commands::terminal::terminal_input,
            commands::terminal::terminal_resize,
            commands::terminal::terminal_scroll,
            commands::terminal::terminal_clear,
            commands::terminal::terminal_stop,
            commands::settings::settings_load,
            commands::settings::settings_save,
            commands::settings::recent_projects,
            commands::system::app_info,
            commands::system::update_app,
            commands::system::exit_app,
            commands::ai::ai_stream,
            commands::ai::ai_cancel,
            commands::ai::ai_secret_set,
            commands::ai::ai_secret_status,
            commands::ai::ai_secret_clear,
            commands::integrations::integration_status,
            commands::integrations::integration_items,
            commands::integrations::slack_post_message,
            commands::plugins::plugins_list,
            commands::plugins::plugin_set_enabled,
        ])
        .run(tauri::generate_context!())
        .expect("failed to start Developer Central");
}
