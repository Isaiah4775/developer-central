use std::path::{Path, PathBuf};

/// Errors surfaced to the frontend are plain strings: the UI shows them verbatim.
pub type CmdResult<T> = Result<T, String>;

/// Canonicalize a user-selected project directory.
pub fn canonical_root(root: &Path) -> Result<PathBuf, String> {
    let canonical = root
        .canonicalize()
        .map_err(|e| format!("Cannot open {}: {e}", root.display()))?;
    if !canonical.is_dir() {
        return Err(format!("{} is not a directory", canonical.display()));
    }
    Ok(canonical)
}

fn is_inside(root: &Path, candidate: &Path) -> bool {
    candidate == root || candidate.starts_with(root)
}

/// Resolve a path that already exists and prove it lives inside the project root.
pub fn inside_root(root: &Path, path: &Path) -> CmdResult<PathBuf> {
    let canonical = path
        .canonicalize()
        .map_err(|e| format!("Cannot access {}: {e}", path.display()))?;
    if !is_inside(root, &canonical) {
        return Err(format!(
            "Refused: {} is outside the open project",
            path.display()
        ));
    }
    Ok(canonical)
}

/// Resolve a path that may not exist yet (create / rename targets).
/// The parent must exist inside the root, so symlink escapes are still caught.
pub fn inside_root_parent(root: &Path, path: &Path) -> CmdResult<PathBuf> {
    if path.exists() {
        return inside_root(root, path);
    }
    let parent = path
        .parent()
        .ok_or_else(|| format!("Invalid path: {}", path.display()))?;
    let canonical_parent = inside_root(root, parent)?;
    let name = path
        .file_name()
        .ok_or_else(|| format!("Invalid path: {}", path.display()))?;
    Ok(canonical_parent.join(name))
}

/// Turn whatever the frontend sends (relative or absolute) into a safe absolute path.
pub fn resolve(root: &Path, raw: &str) -> PathBuf {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "." || trimmed == "/" {
        return root.to_path_buf();
    }
    let as_path = Path::new(trimmed);
    if as_path.is_absolute() {
        as_path.to_path_buf()
    } else {
        root.join(as_path)
    }
}

/// Project-relative path with forward slashes, for display and round-tripping.
pub fn relative(root: &Path, path: &Path) -> String {
    let stripped = path.strip_prefix(root).unwrap_or(path);
    let parts: Vec<String> = stripped
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();
    parts.join("/")
}

/// A single path segment must not smuggle in separators or traversal.
pub fn validate_name(name: &str) -> CmdResult<String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Name cannot be empty".into());
    }
    if trimmed == "." || trimmed == ".." {
        return Err("Invalid name".into());
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains('\0') {
        return Err("Name cannot contain path separators".into());
    }
    Ok(trimmed.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_traversal_names() {
        assert!(validate_name("..").is_err());
        assert!(validate_name("a/b").is_err());
        assert!(validate_name("  ").is_err());
        assert!(validate_name("main.rs").is_ok());
    }

    #[test]
    fn relative_uses_forward_slashes() {
        let root = Path::new("/tmp/project");
        assert_eq!(relative(root, &root.join("src/main.rs")), "src/main.rs");
        assert_eq!(relative(root, root), "");
    }
}
