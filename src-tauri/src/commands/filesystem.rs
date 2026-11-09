use crate::commands::project::FileEntry;
use crate::paths::{self, CmdResult};
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::path::Path;
use tauri::State;

const MAX_TEXT_BYTES: u64 = 2_000_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub path: String,
    pub content: String,
    pub bytes: u64,
    pub lines: usize,
    /// Modification time in milliseconds since the epoch, used for conflict checks.
    pub modified: u64,
}

fn describe(root: &Path, path: &Path) -> FileEntry {
    let metadata = fs::metadata(path).ok();
    FileEntry {
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default(),
        path: paths::relative(root, path),
        is_dir: metadata.as_ref().map(|m| m.is_dir()).unwrap_or(false),
        size: metadata.map(|m| m.len()).unwrap_or(0),
    }
}

#[tauri::command]
pub fn read_text_file(state: State<'_, AppState>, path: String) -> CmdResult<TextFile> {
    let root = state.require_root()?;
    let target = paths::inside_root(&root, &paths::resolve(&root, &path))?;

    let metadata = fs::metadata(&target).map_err(|e| format!("Cannot read file: {e}"))?;
    if metadata.is_dir() {
        return Err("That path is a directory".into());
    }
    if metadata.len() > MAX_TEXT_BYTES {
        return Err(format!(
            "File is too large to open here ({} KB limit)",
            MAX_TEXT_BYTES / 1000
        ));
    }

    let bytes = fs::read(&target).map_err(|e| format!("Cannot read file: {e}"))?;
    let probe = &bytes[..bytes.len().min(8000)];
    if probe.contains(&0) {
        return Err("Binary files cannot be opened in the editor".into());
    }

    let content = String::from_utf8(bytes).map_err(|_| "File is not valid UTF-8 text")?;
    let lines = content.lines().count();

    Ok(TextFile {
        path: paths::relative(&root, &target),
        content,
        bytes: metadata.len(),
        lines,
        modified: modified_millis(&target),
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "status")]
pub enum WriteOutcome {
    Written { entry: FileEntry, modified: u64 },
    Conflict { modified: u64 },
}

/// Save a file, refusing to clobber changes made outside the app.
/// `expected_modified` is the mtime the editor last saw; `None` forces the write.
#[tauri::command]
pub fn write_text_file(
    state: State<'_, AppState>,
    path: String,
    content: String,
    expected_modified: Option<u64>,
) -> CmdResult<WriteOutcome> {
    let root = state.require_root()?;
    let target = paths::inside_root_parent(&root, &paths::resolve(&root, &path))?;

    if let Some(expected) = expected_modified {
        if target.exists() {
            let current = modified_millis(&target);
            if current != 0 && current != expected {
                return Ok(WriteOutcome::Conflict { modified: current });
            }
        }
    }

    fs::write(&target, content.as_bytes()).map_err(|e| format!("Cannot save file: {e}"))?;
    Ok(WriteOutcome::Written {
        entry: describe(&root, &target),
        modified: modified_millis(&target),
    })
}

#[tauri::command]
pub fn create_file(
    state: State<'_, AppState>,
    parent: Option<String>,
    name: String,
) -> CmdResult<FileEntry> {
    let root = state.require_root()?;
    let safe_name = paths::validate_name(&name)?;
    let parent_dir = match parent {
        Some(raw) if !raw.trim().is_empty() => {
            paths::inside_root(&root, &paths::resolve(&root, &raw))?
        }
        _ => root.clone(),
    };

    if !parent_dir.is_dir() {
        return Err("Target folder does not exist".into());
    }
    let target = parent_dir.join(&safe_name);
    if target.exists() {
        return Err(format!("'{safe_name}' already exists"));
    }
    fs::write(&target, b"").map_err(|e| format!("Cannot create file: {e}"))?;
    Ok(describe(&root, &target))
}

#[tauri::command]
pub fn create_directory(
    state: State<'_, AppState>,
    parent: Option<String>,
    name: String,
) -> CmdResult<FileEntry> {
    let root = state.require_root()?;
    let safe_name = paths::validate_name(&name)?;
    let parent_dir = match parent {
        Some(raw) if !raw.trim().is_empty() => {
            paths::inside_root(&root, &paths::resolve(&root, &raw))?
        }
        _ => root.clone(),
    };

    let target = parent_dir.join(&safe_name);
    if target.exists() {
        return Err(format!("'{safe_name}' already exists"));
    }
    fs::create_dir(&target).map_err(|e| format!("Cannot create folder: {e}"))?;
    Ok(describe(&root, &target))
}

#[tauri::command]
pub fn rename_entry(
    state: State<'_, AppState>,
    path: String,
    new_name: String,
) -> CmdResult<FileEntry> {
    let root = state.require_root()?;
    let safe_name = paths::validate_name(&new_name)?;
    let target = paths::inside_root_parent(&root, &paths::resolve(&root, &path))?;

    if target == root {
        return Err("Cannot rename the project root".into());
    }
    let parent = target
        .parent()
        .ok_or_else(|| "Invalid path".to_string())?
        .to_path_buf();
    let destination = parent.join(&safe_name);
    if destination.exists() {
        return Err(format!("'{safe_name}' already exists"));
    }

    fs::rename(&target, &destination).map_err(|e| format!("Cannot rename: {e}"))?;
    Ok(describe(&root, &destination))
}

#[tauri::command]
pub fn delete_entry(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    let root = state.require_root()?;
    let target = paths::inside_root(&root, &paths::resolve(&root, &path))?;

    if target == root {
        return Err("Cannot delete the project root".into());
    }

    let metadata = fs::metadata(&target).map_err(|e| format!("Cannot read entry: {e}"))?;
    if metadata.is_dir() {
        fs::remove_dir_all(&target).map_err(|e| format!("Cannot delete folder: {e}"))?;
    } else {
        fs::remove_file(&target).map_err(|e| format!("Cannot delete file: {e}"))?;
    }
    Ok(())
}

fn modified_millis(path: &Path) -> u64 {
    fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|since| since.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn modified_millis_reflects_writes() {
        let path = std::env::temp_dir().join(format!("dcc-mtime-{}.txt", std::process::id()));
        let mut file = fs::File::create(&path).expect("create temp file");
        file.write_all(b"one").expect("write");
        drop(file);
        let first = modified_millis(&path);

        std::thread::sleep(std::time::Duration::from_millis(25));
        fs::write(&path, b"two").expect("rewrite");
        let second = modified_millis(&path);

        assert!(first > 0, "expected a real timestamp");
        assert!(second >= first, "rewrite must not go backwards");
        let _ = fs::remove_file(&path);
    }

    #[test]
    fn missing_file_has_no_timestamp() {
        let missing = std::env::temp_dir().join("dcc-does-not-exist.txt");
        assert_eq!(modified_millis(&missing), 0);
    }
}
