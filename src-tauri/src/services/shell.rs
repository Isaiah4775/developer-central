//! Guarded command execution for the integrated terminal and the AI agent.
//!
//! Nothing is ever handed to a shell: the line is split into argv, so pipes,
//! redirection and substitution are rejected outright, and every argument must
//! stay inside the project. Each command is then classified. Read-only and
//! build/test commands run freely; anything that can delete, overwrite or
//! publish is `Confirm`, and the caller must pass `approved` after the user has
//! seen the exact command. The UI never hides a command from the user.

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

/// What running a command is allowed to do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Permission {
    /// Cannot modify the project or the machine.
    Safe,
    /// May delete, overwrite, publish or execute arbitrary project code.
    Confirm,
}

/// Commands that only read.
const READ_ONLY: &[&str] = &[
    "ls", "pwd", "echo", "cat", "head", "tail", "wc", "file", "date", "whoami", "uname", "stat",
    "basename", "dirname", "rg", "grep", "find", "which", "tree", "du", "diff", "sort", "uniq",
];

/// Test runners and linters: they read and report, and are the agent's main loop.
const TESTERS: &[&str] = &["pytest", "vitest", "jest", "tsc", "eslint", "prettier", "ruff", "mypy"];

/// Commands that can destroy data; always confirmed.
const DESTRUCTIVE: &[&str] = &[
    "rm", "rmdir", "mv", "dd", "truncate", "shred", "chmod", "chown", "kill", "pkill", "mkfs",
];

/// Interpreters: they run arbitrary project code, so they are confirmed.
const CODE_RUNNERS: &[&str] = &["node", "python3", "python", "npx", "bunx", "tsx", "deno"];

const PACKAGE_MANAGERS: &[&str] = &["npm", "yarn", "pnpm", "bun"];

/// Package scripts that only build or check.
const SAFE_SCRIPTS: &[&str] = &[
    "test", "tests", "build", "check", "lint", "typecheck", "type-check", "format", "verify", "ci",
];

const SAFE_GIT: &[&str] = &[
    "status", "branch", "log", "diff", "show", "rev-parse", "remote", "describe", "ls-files",
    "blame",
];

const CONFIRM_GIT: &[&str] = &[
    "reset", "clean", "checkout", "restore", "push", "rebase", "merge", "stash", "apply",
    "cherry-pick", "revert", "commit", "tag", "init", "rm", "mv",
];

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

fn script_is_safe(name: &str) -> bool {
    SAFE_SCRIPTS.contains(&name)
}

fn known_program(program: &str) -> bool {
    READ_ONLY.contains(&program)
        || TESTERS.contains(&program)
        || DESTRUCTIVE.contains(&program)
        || CODE_RUNNERS.contains(&program)
        || PACKAGE_MANAGERS.contains(&program)
        || matches!(
            program,
            "git" | "cargo" | "go" | "make" | "dotnet" | "swift" | "gradle" | "./gradlew" | "./mvnw"
        )
}

fn arg_escapes(arg: &str) -> bool {
    let value = arg.split_once('=').map(|(_, value)| value).unwrap_or(arg);
    value.starts_with('/')
        || value.starts_with('~')
        || value.contains("..")
        || arg.contains('\u{0}')
}

/// Decide whether a command may run without asking. Unknown programs never get
/// here: `parse` refuses them.
pub fn classify(program: &str, args: &[String]) -> Permission {
    let first = args.first().map(String::as_str).unwrap_or("");

    if DESTRUCTIVE.contains(&program) || CODE_RUNNERS.contains(&program) {
        return Permission::Confirm;
    }
    if READ_ONLY.contains(&program) || TESTERS.contains(&program) {
        // find can act on the tree with flags like -delete or -exec even
        // though its listing form only reads.
        if program == "find"
            && args.iter().any(|arg| {
                arg.starts_with("-delete")
                    || arg.starts_with("-exec")
                    || arg.starts_with("-fprint")
            })
        {
            return Permission::Confirm;
        }
        return Permission::Safe;
    }
    if program == "git" {
        // git remote -v only reads; set-url and friends rewrite config.
        if first == "remote" {
            return match args.get(1).map(String::as_str).unwrap_or("") {
                "-v" | "show" | "get-url" | "--verbose" => Permission::Safe,
                _ => Permission::Confirm,
            };
        }
        if SAFE_GIT.contains(&first) {
            return Permission::Safe;
        }
        if CONFIRM_GIT.contains(&first) {
            return Permission::Confirm;
        }
        // An unfamiliar subcommand is treated as able to change state.
        return Permission::Confirm;
    }
    if PACKAGE_MANAGERS.contains(&program) {
        return match first {
            "test" | "t" | "ci" => Permission::Safe,
            "run" | "run-script" => {
                if script_is_safe(args.get(1).map(String::as_str).unwrap_or("")) {
                    Permission::Safe
                } else {
                    Permission::Confirm
                }
            }
            "--version" | "-v" | "-V" => Permission::Safe,
            // install, add, remove, update, exec, dlx, publish, link…
            _ => Permission::Confirm,
        };
    }
    if program == "cargo" {
        return match first {
            "test" | "check" | "build" | "clippy" | "fmt" | "metadata" | "tree" | "doc"
            | "--version" => Permission::Safe,
            _ => Permission::Confirm,
        };
    }
    if program == "go" {
        return match first {
            "test" | "build" | "vet" | "fmt" => Permission::Safe,
            _ => Permission::Confirm,
        };
    }
    if program == "make" {
        return if script_is_safe(first) {
            Permission::Safe
        } else {
            Permission::Confirm
        };
    }
    Permission::Confirm
}

/// Parse and validate a command line. Returns a human-readable refusal otherwise.
pub fn parse(raw: &str) -> Result<ParsedCommand, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Enter a command".into());
    }
    if let Some(found) = trimmed.chars().find(|c| FORBIDDEN_CHARS.contains(c)) {
        return Err(format!(
            "Refused: shell metacharacter '{found}' is not allowed. Commands run without a shell, so run one command at a time."
        ));
    }

    let mut tokens = trimmed.split_whitespace();
    let program = tokens.next().unwrap_or_default().to_string();
    let args: Vec<String> = tokens.map(str::to_string).collect();

    for arg in &args {
        if arg_escapes(arg) {
            return Err(format!(
                "Refused: '{arg}' leaves the project directory. Use paths relative to the project root."
            ));
        }
    }

    if !known_program(&program) {
        return Err(format!(
            "'{program}' is not available. Allowed: read-only tools (ls, cat, rg, grep, git status…), test and build commands (npm test, npm run build, cargo check, cargo test, pytest, tsc, go test…), and package-manager or interpreter commands, which always ask first."
        ));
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
pub fn run(
    root: &Path,
    cwd: Option<&str>,
    raw: &str,
    approved: bool,
    timeout_secs: Option<u64>,
) -> Result<CommandOutput, String> {
    let parsed = parse(raw)?;

    if classify(&parsed.program, &parsed.args) == Permission::Confirm && !approved {
        return Err(format!(
            "'{}' can change or delete data. It needs your approval before it runs.",
            raw.trim()
        ));
    }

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
    let mut builder = Command::new(&parsed.program);
    builder
        .args(&parsed.args)
        .current_dir(&working_dir)
        .env("GIT_PAGER", "cat")
        .env("PAGER", "cat")
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("CI", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    // Own process group so a timeout can stop the whole tree (e.g. npm's
    // node child), not just the direct child.
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // SAFETY: setpgid with the child's own pid is async-signal-safe.
        unsafe {
            builder.pre_exec(|| {
                libc::setpgid(0, 0);
                Ok(())
            });
        }
    }
    let mut child = builder.spawn()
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
                {
                    // SAFETY: child is still running, so its pid is valid and
                    // the group contains the timed-out tree.
                    unsafe {
                        libc::killpg(child.id() as i32, libc::SIGKILL);
                    }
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
            format!("{stderr}\nCommand stopped after {}s", limit.as_secs())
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
    use std::path::Path;

    fn args(list: &[&str]) -> Vec<String> {
        list.iter().map(|item| item.to_string()).collect()
    }

    #[test]
    fn blocks_shell_metacharacters() {
        assert!(parse("ls | cat").is_err());
        assert!(parse("echo $HOME").is_err());
        assert!(parse("cat a && cat b").is_err());
    }

    #[test]
    fn blocks_paths_outside_project() {
        assert!(parse("cat /etc/passwd").is_err());
        assert!(parse("cat ../secret").is_err());
        assert!(parse("rg --path=/etc/hosts needle").is_err());
    }

    #[test]
    fn blocks_unknown_programs() {
        assert!(parse("curl https://example.com").is_err());
        assert!(parse("sh script.sh").is_err());
    }

    #[test]
    fn allows_read_only_and_build_commands() {
        assert!(parse("ls -la src").is_ok());
        assert!(parse("git status").is_ok());
        assert!(parse("npm test").is_ok());
        assert!(parse("cargo check").is_ok());
        assert!(parse("node --version").is_ok());
    }

    #[test]
    fn classifies_safe_work() {
        assert_eq!(classify("ls", &args(&["-la"])), Permission::Safe);
        assert_eq!(classify("npm", &args(&["test"])), Permission::Safe);
        assert_eq!(classify("npm", &args(&["run", "build"])), Permission::Safe);
        assert_eq!(classify("npm", &args(&["run", "typecheck"])), Permission::Safe);
        assert_eq!(classify("cargo", &args(&["test"])), Permission::Safe);
        assert_eq!(classify("git", &args(&["status"])), Permission::Safe);
        assert_eq!(classify("pytest", &args(&["tests"])), Permission::Safe);
    }

    #[test]
    fn classifies_destructive_work_for_confirmation() {
        assert_eq!(classify("rm", &args(&["-rf", "dist"])), Permission::Confirm);
        assert_eq!(classify("git", &args(&["reset", "--hard"])), Permission::Confirm);
        assert_eq!(classify("git", &args(&["push", "--force"])), Permission::Confirm);
        assert_eq!(classify("npm", &args(&["install"])), Permission::Confirm);
        assert_eq!(classify("npm", &args(&["run", "migrate"])), Permission::Confirm);
        assert_eq!(classify("node", &args(&["script.js"])), Permission::Confirm);
        // Read-only programs with mutating flags must still ask first.
        assert_eq!(classify("find", &args(&[".", "-delete"])), Permission::Confirm);
        assert_eq!(classify("find", &args(&[".", "-exec"])), Permission::Confirm);
        assert_eq!(classify("find", &args(&[".", "-name", "x.ts"])), Permission::Safe);
        assert_eq!(
            classify("git", &args(&["remote", "set-url", "origin", "https://x"])),
            Permission::Confirm
        );
        assert_eq!(classify("git", &args(&["remote", "-v"])), Permission::Safe);
    }

    #[test]
    fn refuses_confirmation_commands_until_approved() {
        let root = Path::new(".");
        let refusal = run(root, None, "rm -rf dist", false, None).unwrap_err();
        assert!(refusal.contains("needs your approval"), "{refusal}");
        let refusal = run(root, None, "git reset --hard", false, None).unwrap_err();
        assert!(refusal.contains("needs your approval"), "{refusal}");
    }
}
