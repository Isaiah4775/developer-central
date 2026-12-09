use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::Command;

const REPOSITORY_URL: &str = "https://github.com/Isaiah4775/developer-central.git";
const REPOSITORY: &str = "Isaiah4775/developer-central";

#[derive(Debug)]
pub struct UpdateResult {
    pub updated: bool,
    pub message: String,
    pub output: String,
    pub restarted: bool,
}

fn login_shell_path() -> OsString {
    let mut paths = Vec::new();
    if let Some(shell) = std::env::var_os("SHELL") {
        if let Ok(output) = Command::new(shell)
            .args(["-l", "-i", "-c", "printf \"%s\" \"$PATH\""])
            .output()
        {
            if output.status.success() {
                paths.extend(std::env::split_paths(
                    String::from_utf8_lossy(&output.stdout).trim(),
                ));
            }
        }
    }

    if let Some(path) = std::env::var_os("PATH") {
        paths.extend(std::env::split_paths(&path));
    }
    paths.extend(
        ["/opt/homebrew/bin", "/usr/local/bin"]
            .iter()
            .map(PathBuf::from),
    );
    if let Some(home) = std::env::var_os("HOME") {
        paths.push(PathBuf::from(home).join(".cargo/bin"));
    }

    let mut unique = Vec::new();
    for path in paths {
        if !unique.contains(&path) {
            unique.push(path);
        }
    }
    std::env::join_paths(unique).unwrap_or_default()
}

fn run_command(mut command: Command, program: &str, args: &[&str]) -> Result<String, String> {
    command.env("PATH", login_shell_path());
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

fn run(root: &Path, program: &str, args: &[&str]) -> Result<String, String> {
    let mut command = Command::new(program);
    command.args(args).current_dir(root);
    run_command(command, program, args)
}

fn build_command(root: &Path, mirror_url: Option<&str>) -> Command {
    let args = ["run", "tauri", "--", "build"];
    let mut command = Command::new("npm");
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

fn latest_commit() -> Result<String, String> {
    let output = run(
        Path::new("."),
        "git",
        &["ls-remote", REPOSITORY_URL, "HEAD"],
    )?;
    output
        .split_whitespace()
        .next()
        .filter(|sha| !sha.is_empty())
        .map(str::to_string)
        .ok_or_else(|| format!("Could not determine the latest commit from {REPOSITORY}."))
}

fn short_sha(sha: &str) -> &str {
    &sha[..sha.len().min(7)]
}

fn managed_repo_path() -> Result<PathBuf, String> {
    let home = std::env::var_os("HOME").map(PathBuf::from).ok_or_else(|| {
        "Could not determine the home directory for the updater cache.".to_string()
    })?;
    #[cfg(target_os = "macos")]
    let cache = home.join("Library/Caches");
    #[cfg(not(target_os = "macos"))]
    let cache = home.join(".cache");
    Ok(cache.join("developer-central/repo"))
}

fn prepare_checkout() -> Result<PathBuf, String> {
    let repo = managed_repo_path()?;
    let parent = repo
        .parent()
        .ok_or_else(|| "Updater cache path has no parent directory.".to_string())?;
    std::fs::create_dir_all(parent)
        .map_err(|error| format!("Could not create updater cache: {error}"))?;
    if !repo.join(".git").exists() {
        run(
            parent,
            "git",
            &["clone", "--depth", "1", REPOSITORY_URL, "repo"],
        )?;
    } else {
        run(&repo, "git", &["fetch", "origin"])?;
        run(&repo, "git", &["reset", "--hard", "origin/HEAD"])?;
    }
    Ok(repo)
}

#[cfg(target_os = "macos")]
fn running_app_bundle() -> Result<PathBuf, String> {
    let executable = std::env::current_exe()
        .map_err(|error| format!("Could not locate the running app: {error}"))?;
    executable
        .ancestors()
        .find(|path| path.extension().is_some_and(|extension| extension == "app"))
        .map(Path::to_path_buf)
        .ok_or_else(|| "Could not locate the running .app bundle.".into())
}

#[cfg(target_os = "macos")]
fn replace_running_app(repo: &Path) -> Result<(), String> {
    let running_app = running_app_bundle()?;
    let built_apps = repo.join("src-tauri/target/release/bundle/macos");
    let running_name = running_app
        .file_name()
        .ok_or_else(|| "The running .app bundle has no name.".to_string())?;
    let mut built_app = None;
    for entry in std::fs::read_dir(&built_apps)
        .map_err(|error| format!("Could not read built app bundles: {error}"))?
    {
        let path = entry
            .map_err(|error| format!("Could not inspect a built app bundle: {error}"))?
            .path();
        if path.extension().is_some_and(|extension| extension == "app")
            && path.file_name() == Some(running_name)
        {
            built_app = Some(path);
            break;
        }
    }
    let built_app = built_app.ok_or_else(|| {
        format!(
            "Could not find {} in the newly built macOS app bundles.",
            running_name.to_string_lossy()
        )
    })?;

    let backup = running_app.with_file_name(format!("{}.old", running_name.to_string_lossy()));
    let staged = running_app.with_file_name(format!("{}.new", running_name.to_string_lossy()));
    if backup.exists() {
        std::fs::remove_dir_all(&backup)
            .map_err(|error| format!("Could not remove the previous app backup: {error}"))?;
    }
    if staged.exists() {
        std::fs::remove_dir_all(&staged)
            .map_err(|error| format!("Could not remove a previous staged app: {error}"))?;
    }
    let mut ditto = Command::new("/usr/bin/ditto");
    ditto.arg(&built_app).arg(&staged);
    if let Err(error) = run_command(ditto, "ditto", &["built app", "staged app"]) {
        let _ = std::fs::remove_dir_all(&staged);
        return Err(error);
    }
    if let Err(error) = std::fs::rename(&running_app, &backup) {
        let _ = std::fs::remove_dir_all(&staged);
        return Err(format!("Could not back up the running app: {error}"));
    }
    if let Err(error) = std::fs::rename(&staged, &running_app) {
        let rollback = std::fs::rename(&backup, &running_app);
        let _ = std::fs::remove_dir_all(&staged);
        return match rollback {
            Ok(()) => Err(format!("Could not install the new app; restored the previous app: {error}")),
            Err(rollback_error) => Err(format!(
                "Could not install the new app ({error}) or restore the previous app ({rollback_error})."
            )),
        };
    }
    Ok(())
}

pub fn update(mirror_url: Option<&str>) -> Result<UpdateResult, String> {
    let mirror_url = normalize_mirror_url(mirror_url)?;
    let remote_commit = latest_commit()?;
    let current_commit = env!("APP_GIT_COMMIT");
    if remote_commit == current_commit {
        return Ok(UpdateResult {
            updated: false,
            message: format!("Already up to date ({}).", short_sha(&remote_commit)),
            output: String::new(),
            restarted: false,
        });
    }

    let root = prepare_checkout()?;
    let mut output = run(&root, "npm", &["ci", "--no-audit", "--no-fund"])?;
    let build = run_build(&root, mirror_url.as_deref())?;
    if !build.is_empty() {
        if !output.is_empty() {
            output.push('\n');
        }
        output.push_str(&build);
    }

    #[cfg(target_os = "macos")]
    replace_running_app(&root)?;

    Ok(UpdateResult {
        updated: true,
        message: format!(
            "Updated and rebuilt from {REPOSITORY} at {}.",
            short_sha(&remote_commit)
        ),
        output,
        restarted: cfg!(target_os = "macos"),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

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

    #[test]
    fn short_sha_limits_commit_display_to_seven_characters() {
        assert_eq!(short_sha("1234567890"), "1234567");
        assert_eq!(short_sha("1234"), "1234");
    }
}
