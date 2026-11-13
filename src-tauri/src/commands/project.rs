use crate::paths::{self, CmdResult};
use crate::services::git::{self, GitInfo};
use crate::state::AppState;
use serde::Serialize;
use std::fs;
use std::path::Path;
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectInfo {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub name: String,
    pub path: String,
    pub dir: String,
}

/// Directories that are never worth rendering in an explorer tree.
const IGNORED: &[&str] = &[
    ".git",
    ".DS_Store",
    "node_modules",
    "target",
    "dist",
    "build",
    ".next",
    ".turbo",
    "__pycache__",
    ".venv",
    "venv",
    ".tools",
    ".freebuff",
    ".cargo",
];

fn is_ignored(name: &str) -> bool {
    IGNORED.contains(&name)
}

fn entry_from(path: &Path, root: &Path) -> Option<FileEntry> {
    let name = path.file_name()?.to_string_lossy().to_string();
    if is_ignored(&name) {
        return None;
    }
    let metadata = fs::metadata(path).ok()?;
    Some(FileEntry {
        name,
        path: paths::relative(root, path),
        is_dir: metadata.is_dir(),
        size: metadata.len(),
    })
}

#[tauri::command]
pub fn open_project(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> CmdResult<ProjectInfo> {
    let canonical = paths::canonical_root(Path::new(&path))?;
    let name = canonical
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| canonical.to_string_lossy().to_string());

    state.set_root(canonical.clone());
    crate::commands::settings::remember_project(&app, &canonical);

    Ok(ProjectInfo {
        name,
        path: canonical.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn close_project(state: State<'_, AppState>) {
    state.clear_root();
}

#[tauri::command]
pub fn current_project(state: State<'_, AppState>) -> Option<ProjectInfo> {
    state.root().map(|root| ProjectInfo {
        name: root
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| root.to_string_lossy().to_string()),
        path: root.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub fn list_directory(
    state: State<'_, AppState>,
    path: Option<String>,
) -> CmdResult<Vec<FileEntry>> {
    let root = state.require_root()?;
    let target = match path {
        Some(raw) if !raw.trim().is_empty() => {
            paths::inside_root(&root, &paths::resolve(&root, &raw))?
        }
        _ => root.clone(),
    };

    if !target.is_dir() {
        return Err(format!("{} is not a directory", target.display()));
    }

    let reader = fs::read_dir(&target)
        .map_err(|e| format!("Cannot read {}: {e}", target.display()))?;

    let mut entries: Vec<FileEntry> = reader
        .flatten()
        .filter_map(|item| entry_from(&item.path(), &root))
        .collect();

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(entries)
}

fn walk(
    dir: &Path,
    root: &Path,
    query: &str,
    depth: usize,
    visited: &mut usize,
    results: &mut Vec<SearchHit>,
) {
    if depth > 12 || *visited > 20_000 || results.len() >= 120 {
        return;
    }
    let reader = match fs::read_dir(dir) {
        Ok(reader) => reader,
        Err(_) => return,
    };

    for item in reader.flatten() {
        if results.len() >= 120 || *visited > 20_000 {
            return;
        }
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        if is_ignored(&name) {
            continue;
        }
        let metadata = match fs::metadata(&path) {
            Ok(meta) => meta,
            Err(_) => continue,
        };

        if metadata.is_dir() {
            walk(&path, root, query, depth + 1, visited, results);
            continue;
        }

        *visited += 1;
        let relative = paths::relative(root, &path);
        if relative.to_lowercase().contains(query) {
            results.push(SearchHit {
                name,
                path: relative.clone(),
                dir: paths::relative(root, path.parent().unwrap_or(root)),
            });
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotFile {
    pub path: String,
    pub content: String,
}

/// Bounds for whole-project context: enough to be useful, small enough that the
/// prompt cannot explode on a large repository.
const SNAPSHOT_MAX_FILE: u64 = 64 * 1024;
const SNAPSHOT_MAX_FILES: usize = 200;
const SNAPSHOT_MAX_CHARS: usize = 200_000;

fn collect_snapshot(
    dir: &Path,
    root: &Path,
    files: &mut Vec<SnapshotFile>,
    chars: &mut usize,
    depth: usize,
) {
    if depth > 12 || files.len() >= SNAPSHOT_MAX_FILES || *chars >= SNAPSHOT_MAX_CHARS {
        return;
    }
    let Ok(reader) = fs::read_dir(dir) else {
        return;
    };

    for item in reader.flatten() {
        if files.len() >= SNAPSHOT_MAX_FILES || *chars >= SNAPSHOT_MAX_CHARS {
            return;
        }
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        if is_ignored(&name) {
            continue;
        }
        let Ok(metadata) = fs::metadata(&path) else {
            continue;
        };
        if metadata.is_dir() {
            collect_snapshot(&path, root, files, chars, depth + 1);
            continue;
        }
        if metadata.len() > SNAPSHOT_MAX_FILE {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        if content.contains('\0') {
            continue;
        }
        *chars += content.len();
        files.push(SnapshotFile {
            path: paths::relative(root, &path),
            content,
        });
    }
}

/// Text snapshot of the project, used when the user attaches the whole codebase
/// to an AI request. Reads are already sandboxed by the project root.
#[tauri::command]
pub fn project_snapshot(state: State<'_, AppState>) -> CmdResult<Vec<SnapshotFile>> {
    let root = state.require_root()?;
    let mut files = Vec::new();
    let mut chars = 0usize;
    collect_snapshot(&root, &root, &mut files, &mut chars, 0);
    Ok(files)
}

#[tauri::command]
pub fn search_files(state: State<'_, AppState>, query: String) -> CmdResult<Vec<SearchHit>> {
    let root = state.require_root()?;
    let needle = query.trim().to_lowercase();
    let mut results = Vec::new();

    if needle.is_empty() {
        return Ok(results);
    }

    let mut visited = 0usize;
    walk(&root, &root, &needle, 0, &mut visited, &mut results);

    // Shorter paths first, then name matches before path-only matches.
    results.sort_by(|a, b| {
        let a_name = a.name.to_lowercase().starts_with(&needle);
        let b_name = b.name.to_lowercase().starts_with(&needle);
        b_name
            .cmp(&a_name)
            .then_with(|| a.path.len().cmp(&b.path.len()))
            .then_with(|| a.path.cmp(&b.path))
    });
    results.truncate(60);
    Ok(results)
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentHit {
    pub path: String,
    pub line: u32,
    pub text: String,
}

/// Bounds for content search: the agent wants a line to look at, not the whole
/// codebase, so a large repository cannot stall the UI or flood the model.
const SEARCH_MAX_FILE: u64 = 512 * 1024;
const SEARCH_MAX_FILES: usize = 4_000;
const SEARCH_MAX_HITS: usize = 60;

fn search_dir(
    dir: &Path,
    root: &Path,
    needle: &str,
    hits: &mut Vec<ContentHit>,
    visited: &mut usize,
    depth: usize,
) {
    if depth > 12 || *visited >= SEARCH_MAX_FILES || hits.len() >= SEARCH_MAX_HITS {
        return;
    }
    let Ok(reader) = fs::read_dir(dir) else {
        return;
    };

    for item in reader.flatten() {
        if *visited >= SEARCH_MAX_FILES || hits.len() >= SEARCH_MAX_HITS {
            return;
        }
        let path = item.path();
        let name = item.file_name().to_string_lossy().to_string();
        if is_ignored(&name) {
            continue;
        }
        let Ok(metadata) = fs::metadata(&path) else {
            continue;
        };
        if metadata.is_dir() {
            search_dir(&path, root, needle, hits, visited, depth + 1);
            continue;
        }
        if metadata.len() > SEARCH_MAX_FILE {
            continue;
        }
        *visited += 1;
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        if content.contains('\0') {
            continue;
        }
        for (index, line) in content.lines().enumerate() {
            if hits.len() >= SEARCH_MAX_HITS {
                return;
            }
            if line.to_lowercase().contains(needle) {
                hits.push(ContentHit {
                    path: paths::relative(root, &path),
                    line: (index + 1) as u32,
                    text: line.trim().chars().take(240).collect(),
                });
            }
        }
    }
}

/// Case-insensitive content search across the project. `search_files` only
/// matches names; an agent needs to find where something is used.
#[tauri::command]
pub fn search_project(state: State<'_, AppState>, query: String) -> CmdResult<Vec<ContentHit>> {
    let root = state.require_root()?;
    let needle = query.trim().to_lowercase();
    if needle.len() < 2 {
        return Err("Search needs at least two characters".into());
    }
    let mut hits = Vec::new();
    let mut visited = 0usize;
    search_dir(&root, &root, &needle, &mut hits, &mut visited, 0);
    Ok(hits)
}

#[tauri::command]
pub fn git_status(state: State<'_, AppState>) -> CmdResult<GitInfo> {
    let root = state.require_root()?;
    Ok(git::inspect(&root))
}
