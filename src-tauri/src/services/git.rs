//! Git introspection for the status bar and Git panel.
//! Stage 1 reads the repository's HEAD directly from `.git`; history, staging and
//! diffs are intentionally left to Stage 5.

use serde::Serialize;
use std::fs;
use std::path::Path;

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
