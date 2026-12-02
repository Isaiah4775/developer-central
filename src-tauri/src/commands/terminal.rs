use crate::paths::CmdResult;
use crate::services::shell::{self, CommandOutput};
use crate::state::AppState;
use std::env;
use tauri::{AppHandle, State};

/// Execute a command through the configured native shell.
#[tauri::command]
pub fn run_command(
    state: State<'_, AppState>,
    command: String,
    cwd: Option<String>,
    approved: Option<bool>,
    shell: Option<String>,
) -> CmdResult<CommandOutput> {
    let root = state.root().unwrap_or_else(|| {
        env::var("HOME")
            .ok()
            .map(std::path::PathBuf::from)
            .or_else(|| env::current_dir().ok())
            .unwrap_or_else(|| std::path::PathBuf::from("."))
    });
    shell::run(
        &state,
        &root,
        cwd.as_deref(),
        &command,
        approved.unwrap_or(false),
        shell.as_deref(),
    )
}

#[tauri::command]
pub fn write_terminal_input(state: State<'_, AppState>, input: String) -> CmdResult<()> {
    state.write_terminal_input(input.as_bytes())
}

#[tauri::command]
pub fn terminate_terminal(state: State<'_, AppState>) -> CmdResult<()> {
    state.terminate_terminal()
}

#[tauri::command]
pub fn terminal_start(
    app: AppHandle,
    state: State<'_, AppState>,
    shell: String,
    cols: u16,
    rows: u16,
) -> CmdResult<String> {
    state.start_interactive_terminal(app, &shell, cols, rows)
}

#[tauri::command]
pub fn terminal_input(
    state: State<'_, AppState>,
    session_id: String,
    input: String,
) -> CmdResult<()> {
    state.interactive_terminal.input(&session_id, &input)
}

#[tauri::command]
pub fn terminal_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> CmdResult<()> {
    state.interactive_terminal.resize(&session_id, cols, rows)
}

#[tauri::command]
pub fn terminal_scroll(
    state: State<'_, AppState>,
    session_id: String,
    delta: i32,
) -> CmdResult<()> {
    state.interactive_terminal.scroll(&session_id, delta)
}

#[tauri::command]
pub fn terminal_clear(state: State<'_, AppState>, session_id: String) -> CmdResult<()> {
    state.interactive_terminal.clear(&session_id)
}

#[tauri::command]
pub fn terminal_stop(state: State<'_, AppState>, session_id: String) -> CmdResult<()> {
    state.interactive_terminal.stop(&session_id)
}
