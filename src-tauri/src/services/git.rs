//! Git workflow: status, diffs, staging, commits, branches and sync.
//!
//! Every invocation is argv-only — no shell — and runs with the open project as
//! its working directory. Paths from the frontend are validated as project
//! relative lexical paths before they reach git, and network-facing operations
//! disable the terminal prompt so they can never hang waiting for input.

use serde::Serialize;
use std::fs;
use std::path::{Component, Path};
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitInfo {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub head: Option<String>,
}

impl GitInfo {
    fn none() -> Self {
        Self {
            is_repo: false,
            branch: None,
            head: None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitChange {
    pub path: String,
    /// Human label for the porcelain code: modified, added, deleted, …
    pub status: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub is_repo: bool,
    pub branch: Option<String>,
    pub head: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub staged: Vec<GitChange>,
    pub unstaged: Vec<GitChange>,
    pub untracked: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitBranches {
    pub current: Option<String>,
    pub local: Vec<String>,
}

/// Read HEAD straight from `.git`; this is the cheap path used by the status bar.
pub fn inspect(root: &Path) -> GitInfo {
    let git_dir = root.join(".git");
    if !git_dir.is_dir() {
        return GitInfo::none();
    }

    let head_raw = match fs::read_to_string(git_dir.join("HEAD")) {
        Ok(value) => value.trim().to_string(),
        Err(_) => return GitInfo { is_repo: true, ..GitInfo::none() },
    };

    // HEAD is either "ref: refs/heads/<branch>" or a detached commit hash.
    if let Some(reference) = head_raw.strip_prefix("ref: ") {
        let branch = reference
            .rsplit('/')
            .next()
            .unwrap_or(reference)
            .to_string();
        let short = read_ref(&git_dir, reference)
            .and_then(|hash| hash.get(0..7).map(str::to_string));
        GitInfo {
            is_repo: true,
            branch: Some(branch),
            head: short,
        }
    } else {
        GitInfo {
            is_repo: true,
            branch: None,
            head: head_raw.get(0..7).map(str::to_string),
        }
    }
}

fn read_ref(git_dir: &Path, reference: &str) -> Option<String> {
    if let Ok(value) = fs::read_to_string(git_dir.join(reference)) {
        let trimmed = value.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    // Unborn branch (fresh repo, no commits yet) or packed refs.
    let packed = fs::read_to_string(git_dir.join("packed-refs")).ok()?;
    packed
        .lines()
        .filter(|line| !line.starts_with('#') && !line.starts_with('^'))
        .find_map(|line| {
            let (hash, name) = line.split_once(' ')?;
            (name.trim() == reference).then(|| hash.to_string())
        })
}

/* ------------------------------- plumbing -------------------------------- */

const MAX_OUTPUT: usize = 200_000;

fn git(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "1")
        .env("LC_ALL", "C")
        .output()
        .map_err(|error| format!("Could not run git: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message = stderr.trim();
        let detail: String = message.chars().take(600).collect();
        return Err(if detail.is_empty() {
            format!("git {} failed", args.join(" "))
        } else {
            detail
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    if stdout.chars().count() > MAX_OUTPUT {
        return Ok(format!(
            "{}\n… [truncated by the app]",
            stdout.chars().take(MAX_OUTPUT).collect::<String>()
        ));
    }
    Ok(stdout)
}

/// Reject absolute paths, parent traversal and empty entries. Git paths are
/// always project relative, so this keeps operations inside the opened folder.
pub fn safe_relative(raw: &str) -> Result<String, String> {
    if raw.trim().is_empty() {
        return Err("A file path is required".into());
    }
    let path = Path::new(raw);
    if path.is_absolute() {
        return Err(format!("{raw} is not a project-relative path"));
    }
    if path.components().any(|part| {
        matches!(
            part,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        )
    }) {
        return Err(format!("{raw} leaves the open project"));
    }
    Ok(raw.to_string())
}

fn safe_paths(paths: &[String]) -> Result<Vec<String>, String> {
    if paths.is_empty() {
        return Err("No files were selected".into());
    }
    paths.iter().map(|path| safe_relative(path)).collect()
}

fn code_label(code: char) -> String {
    match code {
        'M' => "modified",
        'A' => "added",
        'D' => "deleted",
        'R' => "renamed",
        'C' => "copied",
        'U' => "conflict",
        'T' => "typechange",
        _ => "changed",
    }
    .to_string()
}

/// Parse `git status --porcelain=v1 -z`. Renames carry the old path as the next
/// NUL-separated entry, which is consumed so it is not mistaken for a change.
fn parse_porcelain(raw: &str) -> (Vec<GitChange>, Vec<GitChange>, Vec<String>) {
    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut untracked = Vec::new();
    let mut entries = raw.split('\0').filter(|entry| !entry.is_empty());

    while let Some(entry) = entries.next() {
        let mut chars = entry.chars();
        let (Some(x), Some(y)) = (chars.next(), chars.next()) else {
            continue;
        };
        let path: String = entry.chars().skip(3).collect();
        if path.is_empty() {
            continue;
        }

        if x == '?' && y == '?' {
            untracked.push(path);
            continue;
        }
        if x != ' ' {
            staged.push(GitChange {
                path: path.clone(),
                status: code_label(x),
            });
            if x == 'R' || x == 'C' {
                entries.next();
            }
        }
        if y != ' ' {
            unstaged.push(GitChange {
                path,
                status: code_label(y),
            });
        }
    }

    (staged, unstaged, untracked)
}

/* --------------------------------- queries -------------------------------- */

fn empty_status() -> GitStatus {
    GitStatus {
        is_repo: false,
        branch: None,
        head: None,
        upstream: None,
        ahead: 0,
        behind: 0,
        staged: Vec::new(),
        unstaged: Vec::new(),
        untracked: Vec::new(),
    }
}

pub fn status(root: &Path) -> GitStatus {
    let info = inspect(root);
    if !info.is_repo {
        return empty_status();
    }

    let raw = git(root, &["status", "--porcelain=v1", "-z"]).unwrap_or_default();
    let (staged, unstaged, untracked) = parse_porcelain(&raw);

    let upstream = git(
        root,
        &["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
    )
    .ok()
    .map(|value| value.trim().to_string())
    .filter(|value| !value.is_empty());

    let (ahead, behind) =
        match git(root, &["rev-list", "--left-right", "--count", "@{upstream}...HEAD"]) {
            Ok(value) => {
                let mut parts = value.split_whitespace();
                let behind = parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
                let ahead = parts.next().and_then(|n| n.parse().ok()).unwrap_or(0);
                (ahead, behind)
            }
            Err(_) => (0, 0),
        };

    GitStatus {
        is_repo: true,
        branch: info.branch,
        head: info.head,
        upstream,
        ahead,
        behind,
        staged,
        unstaged,
        untracked,
    }
}

pub fn file_diff(root: &Path, path: &str, staged: bool) -> Result<String, String> {
    let path = safe_relative(path)?;
    let args: Vec<&str> = if staged {
        vec!["diff", "--cached", "--no-color", "--", &path]
    } else {
        vec!["diff", "--no-color", "--", &path]
    };
    git(root, &args)
}

pub fn branches(root: &Path) -> GitBranches {
    let info = inspect(root);
    let local = git(root, &["branch", "--format=%(refname:short)"])
        .unwrap_or_default()
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_string)
        .collect();
    GitBranches {
        current: info.branch,
        local,
    }
}

/* -------------------------------- mutations ------------------------------- */

pub fn stage(root: &Path, paths: &[String]) -> Result<String, String> {
    let paths = safe_paths(paths)?;
    let mut args = vec!["add", "--"];
    args.extend(paths.iter().map(String::as_str));
    git(root, &args)?;
    Ok(format!("Staged {} file(s).", paths.len()))
}

pub fn unstage(root: &Path, paths: &[String]) -> Result<String, String> {
    let paths = safe_paths(paths)?;
    let mut args = vec!["restore", "--staged", "--"];
    args.extend(paths.iter().map(String::as_str));
    git(root, &args)?;
    Ok(format!("Unstaged {} file(s).", paths.len()))
}

/// Discard working-tree changes. Untracked files are removed with `git clean`,
/// which is why the UI confirms with the exact paths first.
pub fn discard(root: &Path, paths: &[String], untracked: bool) -> Result<String, String> {
    let paths = safe_paths(paths)?;
    if untracked {
        let mut args = vec!["clean", "-f", "-d", "--"];
        args.extend(paths.iter().map(String::as_str));
        git(root, &args)?;
        return Ok(format!("Deleted {} untracked file(s).", paths.len()));
    }
    let mut args = vec!["restore", "--"];
    args.extend(paths.iter().map(String::as_str));
    git(root, &args)?;
    Ok(format!("Discarded changes in {} file(s).", paths.len()))
}

pub fn commit(root: &Path, message: &str) -> Result<String, String> {
    let message = message.trim();
    if message.is_empty() {
        return Err("Write a commit message first".into());
    }
    if message.chars().count() > 5_000 {
        return Err("The commit message is too long".into());
    }
    let output = git(root, &["commit", "-m", message])?;
    Ok(output.trim().to_string())
}

pub fn push(root: &Path) -> Result<String, String> {
    match git(root, &["push"]) {
        Ok(output) => Ok(output.trim().to_string()),
        Err(error) => {
            // A branch without an upstream needs one explicit first push.
            if error.contains("no upstream branch") || error.contains("has no upstream") {
                let branch = inspect(root)
                    .branch
                    .ok_or_else(|| "Cannot push from a detached HEAD".to_string())?;
                let output = git(root, &["push", "-u", "origin", &branch])?;
                return Ok(output.trim().to_string());
            }
            Err(error)
        }
    }
}

pub fn pull(root: &Path) -> Result<String, String> {
    let output = git(root, &["pull", "--ff-only"])?;
    Ok(output.trim().to_string())
}

fn safe_branch(name: &str) -> Result<String, String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("A branch name is required".into());
    }
    if name.starts_with('-')
        || name.contains("..")
        || name.chars().any(|c| c.is_whitespace() || "~^:?*[\\".contains(c))
    {
        return Err(format!("{name} is not a valid branch name"));
    }
    Ok(name.to_string())
}

pub fn checkout(root: &Path, branch: &str) -> Result<String, String> {
    let branch = safe_branch(branch)?;
    git(root, &["switch", &branch])?;
    Ok(format!("Switched to {branch}."))
}

pub fn create_branch(root: &Path, branch: &str) -> Result<String, String> {
    let branch = safe_branch(branch)?;
    git(root, &["switch", "-c", &branch])?;
    Ok(format!("Created {branch}."))
}

/// Delete a local branch. Git refuses to delete unmerged work unless forced,
/// and the UI only forces after the user confirms.
pub fn delete_branch(root: &Path, branch: &str, force: bool) -> Result<String, String> {
    let branch = safe_branch(branch)?;
    let flag = if force { "-D" } else { "-d" };
    git(root, &["branch", flag, &branch])?;
    Ok(format!("Deleted {branch}."))
}

pub fn fetch(root: &Path) -> Result<String, String> {
    // git fetch reports on stderr, which the shared wrapper drops on success,
    // so run it directly to surface what actually arrived.
    let output = Command::new("git")
        .args(["fetch", "--prune"])
        .current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "1")
        .env("LC_ALL", "C")
        .output()
        .map_err(|error| format!("Could not run git: {error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let detail: String = stderr.trim().chars().take(600).collect();
        return Err(if detail.is_empty() {
            "git fetch failed".to_string()
        } else {
            detail
        });
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    let combined = format!("{stdout}{stderr}").trim().to_string();
    Ok(if combined.is_empty() {
        "Already up to date.".into()
    } else {
        combined
    })
}

pub fn merge(root: &Path, branch: &str) -> Result<String, String> {
    let branch = safe_branch(branch)?;
    let output = git(root, &["merge", "--no-edit", &branch])?;
    Ok(output.trim().to_string())
}

pub fn rebase(root: &Path, onto: &str) -> Result<String, String> {
    let onto = safe_branch(onto)?;
    let output = git(root, &["rebase", &onto])?;
    Ok(output.trim().to_string())
}

/// Abort an in-progress merge or rebase, whichever is underway.
pub fn abort_operation(root: &Path) -> Result<String, String> {
    if git(root, &["rev-parse", "-q", "--verify", "MERGE_HEAD"]).is_ok() {
        git(root, &["merge", "--abort"])?;
        return Ok("Aborted the merge.".into());
    }
    // --git-path always succeeds, so it cannot detect a rebase; REBASE_HEAD
    // only exists while a rebase is underway.
    if git(root, &["rev-parse", "-q", "--verify", "REBASE_HEAD"]).is_ok() {
        git(root, &["rebase", "--abort"])?;
        return Ok("Aborted the rebase.".into());
    }
    Err("No merge or rebase is in progress.".into())
}

/// Files with unresolved conflicts, as reported by `git diff --diff-filter=U`.
pub fn conflicts(root: &Path) -> Vec<String> {
    git(root, &["diff", "--name-only", "--diff-filter=U", "-z"])
        .unwrap_or_default()
        .split('\0')
        .filter(|line| !line.is_empty())
        .map(str::to_string)
        .collect()
}

pub fn stash_list(root: &Path) -> Vec<String> {
    git(root, &["stash", "list"])
        .unwrap_or_default()
        .lines()
        .map(str::to_string)
        .filter(|line| !line.is_empty())
        .collect()
}

pub fn stash_push(root: &Path, message: &str) -> Result<String, String> {
    let message = message.trim();
    let output = if message.is_empty() {
        git(root, &["stash", "push", "--include-untracked"])?
    } else {
        git(root, &["stash", "push", "--include-untracked", "-m", message])?
    };
    Ok(output.trim().to_string())
}

/// `index` is the stash position, such as 0 for `stash@{0}`.
pub fn stash_action(root: &Path, action: &str, index: u32) -> Result<String, String> {
    let verb = match action {
        "apply" | "pop" | "drop" => action,
        _ => return Err(format!("Unknown stash action: {action}")),
    };
    let reference = format!("stash@{{{index}}}");
    let output = git(root, &["stash", verb, &reference])?;
    Ok(output.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn porcelain_separates_staged_unstaged_and_untracked() {
        let raw = "M  src/a.ts\u{0} M src/b.ts\u{0}?? notes.txt\u{0}A  src/c.ts\u{0}";
        let (staged, unstaged, untracked) = parse_porcelain(raw);
        assert_eq!(staged.len(), 2);
        assert_eq!(staged[0].path, "src/a.ts");
        assert_eq!(staged[0].status, "modified");
        assert_eq!(staged[1].status, "added");
        assert_eq!(unstaged.len(), 1);
        assert_eq!(unstaged[0].path, "src/b.ts");
        assert_eq!(untracked, vec!["notes.txt".to_string()]);
    }

    #[test]
    fn a_rename_consumes_its_original_path() {
        let raw = "R  src/new.ts\u{0}src/old.ts\u{0}";
        let (staged, unstaged, untracked) = parse_porcelain(raw);
        assert_eq!(staged.len(), 1);
        assert_eq!(staged[0].path, "src/new.ts");
        assert_eq!(staged[0].status, "renamed");
        assert!(unstaged.is_empty());
        assert!(untracked.is_empty());
    }

    #[test]
    fn paths_cannot_leave_the_project() {
        assert!(safe_relative("src/a.ts").is_ok());
        assert!(safe_relative("../secrets").is_err());
        assert!(safe_relative("/etc/passwd").is_err());
        assert!(safe_relative("src/../../outside").is_err());
        assert!(safe_relative("  ").is_err());
    }

    #[test]
    fn branch_names_are_validated() {
        assert!(safe_branch("feature/git-panel").is_ok());
        assert!(safe_branch("-x").is_err());
        assert!(safe_branch("bad name").is_err());
        assert!(safe_branch("a..b").is_err());
        assert!(safe_branch("x^y").is_err());
    }

    #[test]
    fn status_outside_a_repository_is_empty() {
        let status = status(Path::new("/tmp"));
        assert!(!status.is_repo);
        assert!(status.staged.is_empty());
    }
}
