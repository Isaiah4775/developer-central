use crate::paths::CmdResult;
use crate::services::diagnostics::{self, Problem};
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub fn diagnose_project(state: State<'_, AppState>) -> CmdResult<Vec<Problem>> {
    let root = state.require_root()?;
    Ok(diagnostics::diagnose(&root))
}
