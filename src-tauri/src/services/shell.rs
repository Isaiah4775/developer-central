//! Native shell command execution for the integrated terminal.

use crate::state::AppState;
use serde::Serialize;
use std::io::Read;
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const CWD_MARKER: &str = "__DCC_CWD__=";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandOutput {
    pub command: String,
    pub stdout: String,
    pub stderr: String,
    pub code: i32,
    pub duration_ms: u64,
    pub timed_out: bool,
    pub cwd: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
    Safe,
    Confirm,
}

fn audit_path() -> Option<PathBuf> {
    let base = if cfg!(windows) {
        std::env::var_os("APPDATA").map(PathBuf::from)
    } else if cfg!(target_os = "macos") {
        std::env::var_os("HOME").map(|home| PathBuf::from(home).join("Library/Application Support"))
    } else {
        std::env::var_os("XDG_STATE_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".local/state")))
    }?;
    Some(base.join("com.developercentral").join("terminal-audit.jsonl"))
}

fn redact_command(command: &str) -> String {
    command
        .split_whitespace()
        .map(|part| {
            let lower = part.to_lowercase();
            if ["token=", "password=", "api_key=", "apikey=", "secret="]
                .iter()
                .any(|key| lower.starts_with(key))
            {
                format!("{}[redacted]", part.split('=').next().unwrap_or("secret"))
            } else {
                part.to_string()
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn audit(command: &str, approved: bool, result: &str) {
    let Some(path) = audit_path() else {
        return;
    };
    let Some(parent) = path.parent() else {
        return;
    };
    if std::fs::create_dir_all(parent).is_err() {
        return;
    }
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|value| value.as_secs())
        .unwrap_or_default();
    let line = serde_json::json!({
        "timestamp": timestamp,
        "approved": approved,
        "command": redact_command(command),
        "result": result,
    });
    if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{line}");
    }
}

pub fn classify(program: &str, args: &[String]) -> Permission {
    let command = std::iter::once(program)
        .chain(args.iter().map(String::as_str))
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase();
    let dangerous = [
        "rm ",
        "rm\t",
        "rmdir",
        "del ",
        "erase ",
        "sudo ",
        "su ",
        "chmod ",
        "chown ",
        "kill ",
        "pkill ",
        "shutdown",
        "reboot",
        "git reset --hard",
        "git clean",
        "git push --force",
        "git push -f",
        "npm publish",
        "docker system prune",
        "docker volume rm",
    ];
    if dangerous.iter().any(|needle| command.contains(needle)) {
        Permission::Confirm
    } else {
        Permission::Safe
    }
}

pub fn parse(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter a command".into());
    }
    if trimmed.contains('\0') {
        return Err("Command contains a NUL byte".into());
    }
    Ok(trimmed.to_string())
}

fn read_all<R: Read>(mut reader: R) -> String {
    let mut buffer = Vec::new();
    let _ = reader.read_to_end(&mut buffer);
    String::from_utf8_lossy(&buffer).to_string()
}

fn resolve_working_dir(root: &Path, cwd: Option<&str>) -> Result<PathBuf, String> {
    let candidate = match cwd {
        Some(dir) if !dir.trim().is_empty() => {
            let path = Path::new(dir.trim());
            if path.is_absolute() {
                path.to_path_buf()
            } else {
                root.join(path)
            }
        }
        _ => root.to_path_buf(),
    };

    let canonical = candidate
        .canonicalize()
        .map_err(|e| format!("Cannot enter '{}': {e}", candidate.display()))?;
    if !canonical.is_dir() {
        return Err(format!("{} is not a directory", canonical.display()));
    }
    Ok(canonical)
}

fn shell_is_cd_command(raw: &str) -> bool {
    let first = raw.split_whitespace().next().unwrap_or("");
    first == "cd"
}

fn shell_name(shell: Option<&str>) -> String {
    if let Some(name) = shell.map(str::trim).filter(|name| !name.is_empty()) {
        return name.to_string();
    }
    std::env::var("SHELL")
        .ok()
        .and_then(|value| {
            Path::new(&value)
                .file_name()
                .map(|name| name.to_string_lossy().to_string())
        })
        .unwrap_or_else(|| {
            #[cfg(windows)]
            {
                "cmd".into()
            }
            #[cfg(not(windows))]
            {
                "sh".into()
            }
        })
}

fn shell_basename(name: &str) -> String {
    Path::new(name)
        .file_name()
        .map(|value| value.to_string_lossy().to_string())
        .unwrap_or_else(|| name.to_string())
        .trim()
        .trim_end_matches(".exe")
        .to_lowercase()
}

fn prepare_builder(raw: &str, working_dir: &Path, shell: Option<&str>) -> Command {
    let name = shell_name(shell);
    let basename = shell_basename(&name);
    let is_windows_shell =
        cfg!(windows) && matches!(basename.as_str(), "cmd" | "pwsh" | "powershell");
    let is_powershell = matches!(basename.as_str(), "pwsh" | "powershell");
    let mut builder = if is_windows_shell {
        if basename == "cmd" {
            let mut command = Command::new("cmd");
            command.args(["/D", "/S", "/C", raw]);
            command
        } else {
            let mut command = Command::new(&name);
            command.args(["-NoProfile", "-NonInteractive", "-Command", raw]);
            command
        }
    } else if is_powershell {
        let mut command = Command::new(&name);
        command.args(["-NoProfile", "-NonInteractive", "-Command", raw]);
        command
    } else {
        let mut command = Command::new(&name);
        let command_text = if shell_is_cd_command(raw) {
            format!("{raw}; printf '\\n{CWD_MARKER}%s\\n' \"$PWD\"")
        } else {
            raw.to_string()
        };
        command.args(["-c", &command_text]);
        command
    };

    builder
        .current_dir(working_dir)
        .env("GIT_PAGER", "cat")
        .env("PAGER", "cat")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    builder
}

pub fn run(
    state: &AppState,
    root: &Path,
    cwd: Option<&str>,
    raw: &str,
    approved: bool,
    shell: Option<&str>,
) -> Result<CommandOutput, String> {
    let parsed = parse(raw)?;
    let first = parsed.split_whitespace().next().unwrap_or_default();
    let rest = parsed
        .strip_prefix(first)
        .unwrap_or_default()
        .split_whitespace()
        .map(str::to_string)
        .collect::<Vec<_>>();
    if matches!(classify(first, &rest), Permission::Confirm) && !approved {
        audit(&parsed, false, "blocked");
        return Err("This command needs your approval before it can run.".into());
    }
    audit(&parsed, approved, "started");
    let working_dir = resolve_working_dir(root, cwd)?;
    let started = Instant::now();

    let mut builder = prepare_builder(&parsed, &working_dir, shell);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        unsafe {
            builder.pre_exec(|| {
                libc::setpgid(0, 0);
                Ok(())
            });
        }
    }

    let mut child = builder
        .spawn()
        .or_else(|first_error| {
            let fallback = std::env::var("SHELL")
                .ok()
                .filter(|value| !value.trim().is_empty())
                .unwrap_or_else(|| {
                    if cfg!(windows) {
                        "cmd".into()
                    } else {
                        "sh".into()
                    }
                });
            if fallback == shell_name(shell) {
                return Err(first_error);
            }
            let mut fallback_builder =
                prepare_builder(&parsed, &working_dir, Some(fallback.as_str()));
            fallback_builder.spawn()
        })
        .map_err(|e| format!("Could not start shell '{}': {e}", shell_name(shell)))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    if let Err(error) = state.start_terminal(child) {
        return Err(error);
    }
    let (stdout_tx, stdout_rx) = mpsc::channel();
    let (stderr_tx, stderr_rx) = mpsc::channel();

    if let Some(pipe) = stdout_pipe {
        thread::spawn(move || {
            let _ = stdout_tx.send(read_all(pipe));
        });
    } else {
        let _ = stdout_tx.send(String::new());
    }
    if let Some(pipe) = stderr_pipe {
        thread::spawn(move || {
            let _ = stderr_tx.send(read_all(pipe));
        });
    } else {
        let _ = stderr_tx.send(String::new());
    }

    let code = loop {
        match state.terminal_try_wait() {
            Ok(Some(status)) => break status.code().unwrap_or(-1),
            Ok(None) => thread::sleep(Duration::from_millis(20)),
            Err(e) => {
                audit(&parsed, approved, "wait_failed");
                return Err(format!("Command failed: {e}"));
            }
        }
    };
    state.finish_terminal();
    audit(&parsed, approved, &format!("exit:{code}"));

    let mut stdout = stdout_rx.recv().unwrap_or_default();
    let stderr = stderr_rx.recv().unwrap_or_default();
    let mut cwd_result = None;

    if let Some(index) = stdout.rfind(CWD_MARKER) {
        let before = &stdout[..index];
        let after = stdout[index + CWD_MARKER.len()..].trim();
        cwd_result = after.lines().next().map(|line| line.trim().to_string());
        stdout = before.trim_end().to_string();
    }

    Ok(CommandOutput {
        command: parsed,
        stdout,
        stderr,
        code,
        duration_ms: started.elapsed().as_millis() as u64,
        timed_out: false,
        cwd: cwd_result,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_shell_syntax_and_external_paths() {
        assert!(parse("ls | head -n 5").is_ok());
        assert!(parse("cat /etc/hosts").is_ok());
        assert!(parse("echo $HOME").is_ok());
        assert!(parse("cat a && cat b").is_ok());
        assert!(parse("").is_err());
    }

    #[test]
    fn preserves_double_dash_git_arguments() {
        let command = "git reset --hard origin/main";
        let builder = prepare_builder(command, Path::new("/tmp"), Some("bash"));
        let args: Vec<String> = builder
            .get_args()
            .map(|arg| arg.to_string_lossy().to_string())
            .collect();
        assert_eq!(args, vec!["-c", command]);
    }

    #[test]
    fn requires_approval_for_destructive_commands() {
        assert_eq!(
            classify("git", &["reset".into(), "--hard".into()]),
            Permission::Confirm
        );
        assert_eq!(classify("cargo", &["test".into()]), Permission::Safe);
    }

    #[test]
    fn audit_redacts_common_inline_secrets() {
        assert_eq!(
            redact_command("curl token=abc123 password=hunter2"),
            "curl token[redacted] password[redacted]"
        );
    }
}
