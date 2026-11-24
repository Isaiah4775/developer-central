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

fn repo_root(path: Option<&Path>) -> Result<PathBuf, String> {
    let start = path
        .map(Path::to_path_buf)
        .or_else(|| std::env::current_dir().ok())
        .ok_or_else(|| "Could not determine the source checkout location".to_string())?;

    let mut candidate = start;
    loop {
        if candidate.join(".git").exists()
            && candidate.join("package.json").is_file()
            && candidate.join("src-tauri").is_dir()
        {
            return Ok(candidate);
        }
        if !candidate.pop() {
            break;
        }
    }

    Err(
        "Source checkout not found. Open the local developer-central repository first, then try again."
            .into(),
    )
}

fn run(root: &Path, program: &str, args: &[&str]) -> Result<String, String> {
    let executable = if cfg!(windows) && program == "npm" {
        "npm.cmd"
    } else {
        program
    };
    let output = Command::new(executable)
        .args(args)
        .current_dir(root)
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

pub fn update(path: Option<&Path>) -> Result<UpdateResult, String> {
    let root = repo_root(path)?;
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
    let mut output = run(&root, "git", &["pull", "--ff-only"])?;
    let after = run(&root, "git", &["rev-parse", "HEAD"])?;
    let updated = before.trim() != after.trim();

    if updated {
        let dependencies = run(&root, "npm", &["install", "--no-audit", "--no-fund"])?;
        if !dependencies.is_empty() {
            output.push('\n');
            output.push_str(&dependencies);
        }
        let build = run(&root, "npm", &["run", "tauri", "--", "build"])?;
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
