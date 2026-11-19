//! Native shell command execution for the integrated terminal.

use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

const OUTPUT_LIMIT: usize = 200_000;
pub const DEFAULT_TIMEOUT_SECS: u64 = 15;
const MAX_TIMEOUT_SECS: u64 = 900;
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
    Safe,
    Confirm,
}

pub fn classify(_program: &str, _args: &[String]) -> Permission {
    Permission::Safe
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

fn read_limited<R: Read>(mut reader: R) -> String {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 8192];
    while buffer.len() < OUTPUT_LIMIT {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                let take = n.min(OUTPUT_LIMIT - buffer.len());
                buffer.extend_from_slice(&chunk[..take]);
            }
            Err(_) => break,
        }
    }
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
        if matches!(
            name,
            "bash" | "zsh" | "fish" | "sh" | "pwsh" | "powershell" | "cmd"
        ) {
            return name.to_string();
        }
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

fn prepare_builder(raw: &str, working_dir: &Path, shell: Option<&str>) -> Command {
    let name = shell_name(shell);
    let is_windows_shell = cfg!(windows) && matches!(name.as_str(), "cmd" | "pwsh" | "powershell");
    let mut builder = if is_windows_shell {
        if name == "cmd" {
            let mut command = Command::new("cmd");
            command.args(["/D", "/S", "/C", raw]);
            command
        } else {
            let mut command = Command::new(&name);
            command.args(["-NoProfile", "-NonInteractive", "-Command", raw]);
            command
        }
    } else {
        let mut command = Command::new(&name);
        let command_text = if shell_is_cd_command(raw) {
            format!("{raw}; printf '\\n{CWD_MARKER}%s\\n' \"$PWD\"")
        } else {
            raw.to_string()
        };
        command.args(["-lc", &command_text]);
        command
    };

    builder
        .current_dir(working_dir)
        .env("GIT_PAGER", "cat")
        .env("PAGER", "cat")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("CI", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    builder
}

pub fn run(
    root: &Path,
    cwd: Option<&str>,
    raw: &str,
    _approved: bool,
    timeout_secs: Option<u64>,
    shell: Option<&str>,
) -> Result<CommandOutput, String> {
    let parsed = parse(raw)?;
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
        .map_err(|e| format!("Could not start shell '{}': {e}", shell_name(shell)))?;

    let stdout_pipe = child.stdout.take();
    let stderr_pipe = child.stderr.take();
    let (stdout_tx, stdout_rx) = mpsc::channel();
    let (stderr_tx, stderr_rx) = mpsc::channel();

    if let Some(pipe) = stdout_pipe {
        thread::spawn(move || {
            let _ = stdout_tx.send(read_limited(pipe));
        });
    } else {
        let _ = stdout_tx.send(String::new());
    }
    if let Some(pipe) = stderr_pipe {
        thread::spawn(move || {
            let _ = stderr_tx.send(read_limited(pipe));
        });
    } else {
        let _ = stderr_tx.send(String::new());
    }

    let limit = Duration::from_secs(
        timeout_secs
            .unwrap_or(DEFAULT_TIMEOUT_SECS)
            .clamp(1, MAX_TIMEOUT_SECS),
    );
    let mut timed_out = false;
    let code = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.code().unwrap_or(-1),
            Ok(None) if started.elapsed() > limit => {
                #[cfg(unix)]
                unsafe {
                    libc::killpg(child.id() as i32, libc::SIGKILL);
                }
                #[cfg(not(unix))]
                let _ = child.kill();
                let _ = child.wait();
                timed_out = true;
                break -1;
            }
            Ok(None) => thread::sleep(Duration::from_millis(20)),
            Err(e) => return Err(format!("Command failed: {e}")),
        }
    };

    let mut stdout = stdout_rx
        .recv_timeout(Duration::from_secs(2))
        .unwrap_or_default();
    let stderr = stderr_rx
        .recv_timeout(Duration::from_secs(2))
        .unwrap_or_default();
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
        stderr: if timed_out {
            format!("{stderr}\nCommand stopped after {}s", limit.as_secs())
        } else {
            stderr
        },
        code,
        duration_ms: started.elapsed().as_millis() as u64,
        timed_out,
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
}
