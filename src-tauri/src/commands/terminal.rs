use crate::paths::CmdResult;
use crate::services::shell::{self, CommandOutput};
use crate::state::AppState;
use tauri::State;

/// Execute a validated, read-only command inside the open project.
/// See `services::shell` for the allowlist and the sandbox rules.
#[tauri::command]
pub fn run_command(
    state: State<'_, AppState>,
    command: String,
    cwd: Option<String>,
) -> CmdResult<CommandOutput> {
    let root = state.require_root()?;
    shell::run(&root, cwd.as_deref(), &command)
}
