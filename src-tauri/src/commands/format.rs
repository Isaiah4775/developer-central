use crate::paths::{self, CmdResult};
use crate::services::format;
use crate::state::AppState;
use tauri::State;

/// Format buffer contents with the file's external formatter.
/// Returns the formatted text; an error means the buffer is unchanged.
#[tauri::command]
pub fn format_file(
    state: State<'_, AppState>,
    path: String,
    content: String,
    language: String,
) -> CmdResult<String> {
    let root = state.require_root()?;
    let _target = paths::inside_root(&root, &paths::resolve(&root, &path))?;
    format::format(&path, &content, &language, &root)
}
