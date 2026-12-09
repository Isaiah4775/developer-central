use std::path::{Path, PathBuf};
use std::process::Command;

const REPOSITORY: &str = "Isaiah4775/developer-central";
const LEGACY_REPOSITORY: &str = "Isaiah4775/dev-command-center";

#[derive(Debug)]
pub struct UpdateResult {
    pub updated: bool,
    pub message: String,
    pub output: String,
}

fn find_repo_root(start: &Path) -> Option<PathBuf> {
    let mut candidate = start.to_path_buf();
    loop {
        if candidate.join(".git").exists()
            && candidate.join("package.json").is_file()
            && candidate.join("src-tauri").is_dir()
        {
            return Some(candidate);
        }
        if !candidate.pop() {
            break;
        }
    }
    None
}

fn repo_root_from(
    path: Option<&Path>,
    working_directory: Option<&Path>,
    managed_checkout: Option<&Path>,
) -> Result<PathBuf, String> {
    path.and_then(find_repo_root)
        .or_else(|| working_directory.and_then(find_repo_root))
        .or_else(|| managed_checkout.and_then(find_repo_root))
        .ok_or_else(|| {
            "Source checkout not found and the managed checkout could not be located.".into()
        })
}

fn clone_checkout(path: &Path) -> Result<String, String> {
    if path.exists() {
        return Err(format!(
            "Managed source checkout path already exists but is not a valid checkout: {}",
            path.display()
        ));
    }
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("Could not create source checkout directory: {error}"))?;
    }
    run(
        path.parent().unwrap_or_else(|| Path::new(".")),
        "git",
        &[
            "clone",
            "--depth",
            "1",
            "--branch",
            "main",
            "https://github.com/Isaiah4775/developer-central.git",
            path.to_str()
                .ok_or_else(|| "Source checkout path is not valid UTF-8".to_string())?,
        ],
    )
}

fn run_command(mut command: Command, program: &str, args: &[&str]) -> Result<String, String> {
    let output = command
        .output()
        .map_err(|error| format!("Could not run {program}: {error}"))?;
    let mut text = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !stderr.is_empty() {
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&stderr);
    }
    if !output.status.success() {
        return Err(format!("{program} {} failed:\n{text}", args.join(" ")));
    }
    Ok(text)
}

fn executable(program: &str) -> &str {
    if cfg!(windows) && program == "npm" {
        "npm.cmd"
    } else {
        program
    }
}

fn run_with_env(
    root: &Path,
    program: &str,
    args: &[&str],
    env: Option<(&str, &str)>,
) -> Result<String, String> {
    let mut command = Command::new(executable(program));
    command.args(args).current_dir(root);
    if let Some((name, value)) = env {
        command.env(name, value);
    }
    run_command(command, program, args)
}

fn build_command(root: &Path, mirror_url: Option<&str>) -> Command {
    let args = ["run", "tauri", "--", "build"];
    let mut command = Command::new(executable("npm"));
    command
        .args(args)
        .current_dir(root)
        .env_remove("GHOSTTY_RELEASE_URL");
    if let Some(url) = mirror_url {
        command.env("GHOSTTY_RELEASE_URL", url);
    }
    command
}

fn run_build(root: &Path, mirror_url: Option<&str>) -> Result<String, String> {
    run_command(
        build_command(root, mirror_url),
        "npm",
        &["run", "tauri", "--", "build"],
    )
}

fn run(root: &Path, program: &str, args: &[&str]) -> Result<String, String> {
    run_with_env(root, program, args, None)
}

fn normalize_mirror_url(mirror_url: Option<&str>) -> Result<Option<String>, String> {
    let Some(url) = mirror_url.map(str::trim).filter(|url| !url.is_empty()) else {
        return Ok(None);
    };
    let Some((scheme, remainder)) = url.split_once("://") else {
        return Err("Ghostty mirror URL must start with http:// or https://".into());
    };
    let authority = remainder.split('/').next().unwrap_or_default();
    if !matches!(scheme, "http" | "https")
        || authority.is_empty()
        || authority.contains('@')
        || url.chars().any(char::is_whitespace)
        || url.contains('?')
        || url.contains('#')
    {
        return Err("Ghostty mirror URL must be an http(s) base URL without credentials, query, or fragment".into());
    }
    Ok(Some(url.trim_end_matches('/').to_string()))
}

pub fn update(
    path: Option<&Path>,
    managed_checkout: &Path,
    mirror_url: Option<&str>,
) -> Result<UpdateResult, String> {
    let mirror_url = normalize_mirror_url(mirror_url)?;
    let working_directory = std::env::current_dir().ok();
    let (root, cloned, cloned_output) =
        match repo_root_from(path, working_directory.as_deref(), Some(managed_checkout)) {
            Ok(root) => (root, false, String::new()),
            Err(_) => (
                managed_checkout.to_path_buf(),
                true,
                clone_checkout(managed_checkout)?,
            ),
        };
    let remote = run(&root, "git", &["remote", "get-url", "origin"])?;
    let remote = remote.to_lowercase();
    if !remote.contains(&REPOSITORY.to_lowercase())
        && !remote.contains(&LEGACY_REPOSITORY.to_lowercase())
    {
        return Err(format!(
            "The selected folder is not {REPOSITORY}. Git remote: {}",
            remote.trim()
        ));
    }

    let status = run(&root, "git", &["status", "--porcelain"])?;
    if !status.trim().is_empty() {
        return Err(
            "The source checkout has uncommitted changes. Commit or stash them before updating."
                .into(),
        );
    }

    let before = run(&root, "git", &["rev-parse", "HEAD"])?;
    let mut output = cloned_output;
    let pull = run(&root, "git", &["pull", "--ff-only"])?;
    if !pull.is_empty() {
        if !output.is_empty() {
            output.push('\n');
        }
        output.push_str(&pull);
    }
    let after = run(&root, "git", &["rev-parse", "HEAD"])?;
    let updated = cloned || before.trim() != after.trim();

    if updated {
        let dependencies = run(&root, "npm", &["ci", "--no-audit", "--no-fund"])?;
        if !dependencies.is_empty() {
            output.push('\n');
            output.push_str(&dependencies);
        }
        let build = run_build(&root, mirror_url.as_deref())?;
        if !build.is_empty() {
            output.push('\n');
            output.push_str(&build);
        }
    }

    Ok(UpdateResult {
        updated,
        message: if updated {
            format!("Updated and rebuilt from {REPOSITORY}.")
        } else {
            "Already up to date; no rebuild was needed.".into()
        },
        output,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir() -> PathBuf {
        let timestamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("system clock should be after Unix epoch")
            .as_nanos();
        std::env::temp_dir().join(format!(
            "developer-central-updater-{}-{timestamp}",
            std::process::id()
        ))
    }

    fn create_checkout(path: &Path) {
        fs::create_dir_all(path.join(".git")).unwrap();
        fs::create_dir_all(path.join("src-tauri")).unwrap();
        fs::write(path.join("package.json"), "{}").unwrap();
    }

    #[test]
    fn falls_back_to_working_directory_when_open_project_is_not_checkout() {
        let root = temp_dir();
        let project = root.join("project");
        let checkout = root.join("checkout");
        fs::create_dir_all(&project).unwrap();
        create_checkout(&checkout);

        let result = repo_root_from(Some(&project), Some(&checkout), None);

        assert_eq!(result.unwrap(), checkout);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finds_managed_checkout_when_no_project_or_working_checkout_exists() {
        let root = temp_dir();
        let checkout = root.join("checkout");
        create_checkout(&checkout);

        let result = repo_root_from(None, None, Some(&checkout));

        assert_eq!(result.unwrap(), checkout);
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn normalizes_valid_mirror_base_url() {
        assert_eq!(
            normalize_mirror_url(Some(" https://mirror.example/releases/ ")).unwrap(),
            Some("https://mirror.example/releases".into())
        );
        assert_eq!(normalize_mirror_url(Some("  ")).unwrap(), None);
    }

    #[test]
    fn rejects_invalid_mirror_urls() {
        for invalid in [
            "ftp://mirror.example/releases",
            "https://user:password@mirror.example/releases",
            "https://mirror.example/releases?token=secret",
            "https://mirror.example/releases#fragment",
        ] {
            assert!(normalize_mirror_url(Some(invalid)).is_err(), "{invalid}");
        }
    }

    #[test]
    fn build_uses_only_the_configured_mirror() {
        let root = Path::new("/checkout");
        let configured = build_command(root, Some("https://mirror.example/release"));
        let env = configured
            .get_envs()
            .find(|(name, _)| *name == "GHOSTTY_RELEASE_URL")
            .map(|(_, value)| value);
        assert_eq!(
            env,
            Some(Some(std::ffi::OsStr::new("https://mirror.example/release")))
        );

        let upstream = build_command(root, None);
        let env = upstream
            .get_envs()
            .find(|(name, _)| *name == "GHOSTTY_RELEASE_URL")
            .map(|(_, value)| value);
        assert_eq!(env, Some(None));
    }
}
