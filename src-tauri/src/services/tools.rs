//! External tools the command center talks to: editors that can open a
//! project folder, Docker, and the toolchains found on this machine.
//!
//! Every check runs a real command and reports what it actually found. Nothing
//! is assumed from file names alone for toolchain versions.

use serde::Serialize;
use std::path::Path;
use std::process::Command;

/* ------------------------------- helpers -------------------------------- */

/// Run a program with fixed arguments and no shell. Returns trimmed stdout.
fn run(program: &str, args: &[&str], root: Option<&Path>) -> Result<String, String> {
    let mut command = Command::new(program);
    command.args(args);
    if let Some(root) = root {
        command.current_dir(root);
    }
    let output = command
        .output()
        .map_err(|error| format!("{program} is not available: {error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message = stderr.trim();
        return Err(if message.is_empty() {
            format!("{program} exited with an error")
        } else {
            message.to_string()
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// Whether a program exists on the PATH, found by actually spawning `--version`.
fn version_of(program: &str, args: &[&str]) -> Option<String> {
    run(program, args, None)
        .ok()
        .and_then(|out| out.lines().next().map(str::to_string))
}

/* ----------------------------- editors (S6) ---------------------------- */

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EditorInfo {
    pub id: String,
    pub name: String,
    pub command: String,
    pub available: bool,
}

/// Editors that accept a folder path on the command line.
const EDITORS: &[(&str, &str, &str)] = &[
    ("vscode", "VS Code", "code"),
    ("cursor", "Cursor", "cursor"),
    ("zed", "Zed", "zed"),
];

pub fn editors() -> Vec<EditorInfo> {
    EDITORS
        .iter()
        .map(|(id, name, command)| EditorInfo {
            id: (*id).into(),
            name: (*name).into(),
            command: (*command).into(),
            available: which(command),
        })
        .collect()
}

/// Looks for the command on the PATH without running it, for editors whose
/// CLI does not support `--version`.
fn which(command: &str) -> bool {
    run("which", &[command], None).is_ok()
}

/// Opens `root` in the chosen editor. The editor id must come from `EDITORS`.
pub fn open_in_editor(root: &Path, editor_id: &str) -> Result<String, String> {
    let (_, name, command) = EDITORS
        .iter()
        .find(|(id, _, _)| *id == editor_id)
        .ok_or_else(|| format!("Unknown editor: {editor_id}"))?;
    let folder = root
        .to_str()
        .ok_or_else(|| "The project path is not valid UTF-8".to_string())?;
    if !which(command) {
        return Err(format!(
            "{name} is not on your PATH. Install its command-line launcher, then try again."
        ));
    }
    run(command, &[folder], None)?;
    Ok(format!("Opened the project in {name}."))
}

/* ------------------------------ docker (S6) ---------------------------- */

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DockerContainer {
    pub id: String,
    pub name: String,
    pub image: String,
    pub state: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DockerStatus {
    pub installed: bool,
    pub running: bool,
    pub message: String,
}

pub fn docker_status() -> DockerStatus {
    match version_of("docker", &["--version"]) {
        None => DockerStatus {
            installed: false,
            running: false,
            message: "Docker is not installed or not on your PATH.".into(),
        },
        Some(version) => match run("docker", &["info", "--format", "{{.ServerVersion}}"], None) {
            Ok(server) if !server.is_empty() => DockerStatus {
                installed: true,
                running: true,
                message: format!("{version} · engine {server}"),
            },
            _ => DockerStatus {
                installed: true,
                running: false,
                message: "Docker is installed but the engine is not running. Start Docker Desktop."
                    .into(),
            },
        },
    }
}

pub fn parse_container_lines(raw: &str) -> Vec<DockerContainer> {
    raw.lines()
        .filter_map(|line| {
            let mut parts = line.split('\t');
            Some(DockerContainer {
                id: parts.next()?.to_string(),
                name: parts.next()?.to_string(),
                image: parts.next()?.to_string(),
                state: parts.next()?.to_string(),
                status: parts.next().unwrap_or_default().to_string(),
            })
        })
        .collect()
}

pub fn docker_containers() -> Result<Vec<DockerContainer>, String> {
    let raw = run(
        "docker",
        &[
            "ps",
            "-a",
            "--format",
            "{{.ID}}\t{{.Names}}\t{{.Image}}\t{{.State}}\t{{.Status}}",
        ],
        None,
    )?;
    Ok(parse_container_lines(&raw))
}

/// Starts or stops one container. The id must look like a Docker id or name,
/// so it cannot be read as a flag.
pub fn docker_container_action(id: &str, action: &str) -> Result<String, String> {
    let (verb, past) = match action {
        "start" => ("start", "Started"),
        "stop" => ("stop", "Stopped"),
        _ => return Err(format!("Unknown container action: {action}")),
    };
    let valid = !id.is_empty()
        && !id.starts_with('-')
        && id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-' || c == '.');
    if !valid {
        return Err("That is not a valid container id".into());
    }
    run("docker", &[verb, id], None)?;
    Ok(format!("{past} {id}."))
}

/* -------------------------- environment (S7) -------------------------- */

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Toolchain {
    pub id: String,
    pub name: String,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct EnvironmentReport {
    /// Project types inferred from marker files in the project root.
    pub project_types: Vec<String>,
    /// Toolchains found on this machine, with the version each one reports.
    pub toolchains: Vec<Toolchain>,
}

/// Project types indicated by well-known marker files in the root folder.
pub fn project_types(root: &Path) -> Vec<String> {
    const MARKERS: &[(&str, &str)] = &[
        ("package.json", "Node.js"),
        ("Cargo.toml", "Rust"),
        ("pyproject.toml", "Python"),
        ("requirements.txt", "Python"),
        ("go.mod", "Go"),
        ("Gemfile", "Ruby"),
        ("pom.xml", "Java (Maven)"),
        ("build.gradle", "Java (Gradle)"),
        ("Dockerfile", "Docker"),
        ("docker-compose.yml", "Docker Compose"),
        ("compose.yaml", "Docker Compose"),
    ];
    let mut found: Vec<String> = Vec::new();
    for (file, kind) in MARKERS {
        if root.join(file).is_file() && !found.iter().any(|k| k == kind) {
            found.push((*kind).to_string());
        }
    }
    found
}

pub fn environment(root: &Path) -> EnvironmentReport {
    let probes: &[(&str, &str, &str, &[&str])] = &[
        ("node", "Node.js", "node", &["--version"]),
        ("npm", "npm", "npm", &["--version"]),
        ("python", "Python", "python3", &["--version"]),
        ("rust", "Rust", "rustc", &["--version"]),
        ("cargo", "Cargo", "cargo", &["--version"]),
        ("go", "Go", "go", &["version"]),
        ("docker", "Docker", "docker", &["--version"]),
    ];
    let toolchains = probes
        .iter()
        .map(|(id, name, program, args)| Toolchain {
            id: (*id).into(),
            name: (*name).into(),
            version: version_of(program, args),
        })
        .collect();
    EnvironmentReport {
        project_types: project_types(root),
        toolchains,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_docker_container_rows() {
        let raw = "abc123\tweb\tnginx:1.27\trunning\tUp 2 minutes\ndef456\tdb\tpostgres:16\texited\tExited (0)";
        let rows = parse_container_lines(raw);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].name, "web");
        assert_eq!(rows[1].state, "exited");
    }

    #[test]
    fn rejects_container_ids_that_look_like_flags() {
        assert!(docker_container_action("--privileged", "start").is_err());
        assert!(docker_container_action("abc; rm", "stop").is_err());
        assert!(docker_container_action("abc", "delete").is_err());
    }

    #[test]
    fn unknown_editor_is_rejected() {
        let result = open_in_editor(Path::new("/tmp"), "notepad");
        assert!(result.is_err());
    }

    #[test]
    fn detects_project_types_from_markers() {
        let dir = std::env::temp_dir().join(format!("dcc-env-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("package.json"), "{}").unwrap();
        std::fs::write(dir.join("Dockerfile"), "FROM scratch").unwrap();
        let types = project_types(&dir);
        assert!(types.contains(&"Node.js".to_string()));
        assert!(types.contains(&"Docker".to_string()));
        assert!(!types.contains(&"Rust".to_string()));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
