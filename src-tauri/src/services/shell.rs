//! Guarded command execution for the integrated terminal.
//!
//! Stage 1 deliberately ships a *safe* subset instead of a free-form shell:
//! commands are parsed into argv (never handed to a shell), matched against an
//! allowlist, blocked from absolute / parent-traversing paths, and confined to
//! the project root. A real PTY session replaces this in a later stage.

use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

const OUTPUT_LIMIT: usize = 200_000;
const TIMEOUT: Duration = Duration::from_secs(15);

/// Commands that only ever read project state and cannot mutate the machine.
const SAFE_BINARIES: &[&str] = &[
    "ls", "pwd", "echo", "cat", "head", "tail", "wc", "file", "date", "whoami", "uname", "stat",
    "basename", "dirname",
];

/// Read-only git subcommands.
const SAFE_GIT_SUBCOMMANDS: &[&str] = &[
    "status", "branch", "log", "diff", "show", "rev-parse", "remote", "describe",
];

/// Toolchain probes: usable, but only with version flags.
const VERSION_ONLY_BINARIES: &[&str] = &["node", "npm", "cargo", "rustc", "python3", "deno", "bun"];

const FORBIDDEN_CHARS: &[char] = &[
    '|', ';', '&', '$', '`', '>', '<', '\n', '\r', '\\', '*', '?', '~', '(', ')', '{', '}',
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandOutput {
    pub command: String,
    pub stdout: String,
    pub stderr: String,
    pub code: i32,
    pub duration_ms: u64,
    pub timed_out: bool,
}

#[derive(Debug)]
pub struct ParsedCommand {
    pub program: String,
    pub args: Vec<String>,
}

/// Parse and validate a command line. Returns a human-readable refusal otherwise.
pub fn parse(raw: &str) -> Result<ParsedCommand, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter a command".into());
    }
    if let Some(found) = trimmed.chars().find(|c| FORBIDDEN_CHARS.contains(c)) {
        return Err(format!(
            "Refused: shell metacharacter '{found}' is not allowed in Stage 1"
        ));
    }

    let mut tokens = trimmed.split_whitespace();
    let program = tokens.next().unwrap_or_default().to_string();
    let args: Vec<String> = tokens.map(str::to_string).collect();

    for arg in &args {
        if arg.starts_with('/') || arg.contains("..") {
            return Err(format!(
                "Refused: '{arg}' leaves the project directory. Use paths relative to the project root."
            ));
        }
        if arg.chars().any(|c| c == '\u{0}') {
            return Err("Refused: invalid argument".into());
        }
    }

    let known = SAFE_BINARIES.contains(&program.as_str())
        || program == "git"
        || VERSION_ONLY_BINARIES.contains(&program.as_str());

    if !known {
        return Err(format!(
            "'{program}' is not available in Stage 1. Allowed: ls, pwd, echo, cat, head, tail, wc, file, stat, date, whoami, uname, git status|branch|log|diff|show, and --version probes."
        ));
    }

    if VERSION_ONLY_BINARIES.contains(&program.as_str())
        && !args
            .iter()
            .all(|arg| arg == "--version" || arg == "-v" || arg == "-V")
    {
        return Err(format!(
            "'{program}' can only be probed with --version in Stage 1"
        ));
    }

    if program == "git" {
        match args.first() {
            None => return Err("Usage: git status | branch | log | diff | show".into()),
            Some(sub) if SAFE_GIT_SUBCOMMANDS.contains(&sub.as_str()) => {}
            Some(sub) => {
                return Err(format!(
                    "git {sub} is not enabled yet. Allowed: {}",
                    SAFE_GIT_SUBCOMMANDS.join(", ")
                ))
            }
        }
    }

    Ok(ParsedCommand { program, args })
}

fn read_limited<R: Read>(mut reader: R) -> String {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 8192];
    loop {
        match reader.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                if buffer.len() < OUTPUT_LIMIT {
                    let take = n.min(OUTPUT_LIMIT - buffer.len());
                    buffer.extend_from_slice(&chunk[..take]);
                }
            }
            Err(_) => break,
        }
    }
    String::from_utf8_lossy(&buffer).to_string()
}

/// Run a validated command with the project root (or a subdirectory of it) as cwd.
pub fn run(root: &Path, cwd: Option<&str>, raw: &str) -> Result<CommandOutput, String> {
    let parsed = parse(raw)?;

    let working_dir: PathBuf = match cwd {
        Some(dir) if !dir.trim().is_empty() => {
            let candidate = super::super::paths::resolve(root, dir);
            let safe = super::super::paths::inside_root(root, &candidate)?;
            if !safe.is_dir() {
                return Err(format!("{dir} is not a directory"));
            }
            safe
        }
        _ => root.to_path_buf(),
    };

    let started = Instant::now();
    let mut child = Command::new(&parsed.program)
        .args(&parsed.args)
        .current_dir(&working_dir)
        .env("GIT_PAGER", "cat")
        .env("PAGER", "cat")
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Could not run '{}': {e}", parsed.program))?;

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

    let mut timed_out = false;
    let code = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.code().unwrap_or(-1),
            Ok(None) if started.elapsed() > TIMEOUT => {
                let _ = child.kill();
                let _ = child.wait();
                timed_out = true;
                break -1;
            }
            Ok(None) => thread::sleep(Duration::from_millis(20)),
            Err(e) => return Err(format!("Command failed: {e}")),
        }
    };

    let stdout = stdout_rx
        .recv_timeout(Duration::from_secs(2))
        .unwrap_or_default();
    let stderr = stderr_rx
        .recv_timeout(Duration::from_secs(2))
        .unwrap_or_default();

    Ok(CommandOutput {
        command: raw.trim().to_string(),
        stdout,
        stderr: if timed_out {
            format!("{stderr}\nCommand stopped after {}s", TIMEOUT.as_secs())
        } else {
            stderr
        },
        code,
        duration_ms: started.elapsed().as_millis() as u64,
        timed_out,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_shell_metacharacters() {
        assert!(parse("ls | cat").is_err());
        assert!(parse("rm -rf /").is_err());
        assert!(parse("echo $HOME").is_err());
    }

    #[test]
    fn blocks_paths_outside_project() {
        assert!(parse("cat /etc/passwd").is_err());
        assert!(parse("cat ../secret").is_err());
    }

    #[test]
    fn allows_safe_commands() {
        assert!(parse("ls -la src").is_ok());
        assert!(parse("git status").is_ok());
        assert!(parse("node --version").is_ok());
        assert!(parse("git push").is_err());
        assert!(parse("node index.js").is_err());
    }
}
