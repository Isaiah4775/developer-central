use crate::paths::CmdResult;
use crate::services::shell::{self, CommandOutput};
use crate::state::AppState;
use tauri::State;

/// Execute a validated command inside the open project.
///
/// `services::shell` owns the sandbox: argv-only parsing, project-confined paths
/// and a permission classification. Anything that can delete or overwrite needs
/// `approved`, which the UI only sets after showing the exact command.
#[tauri::command]
pub fn run_command(
    state: State<'_, AppState>,
    command: String,
    cwd: Option<String>,
    approved: Option<bool>,
    timeout_secs: Option<u64>,
    shell: Option<String>,
) -> CmdResult<CommandOutput> {
    let root = state.require_root()?;
    shell::run(
        &root,
        cwd.as_deref(),
        &command,
        approved.unwrap_or(false),
        timeout_secs,
        shell.as_deref(),
    )
}
