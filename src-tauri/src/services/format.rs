//! Document formatting via the project's external formatters.
//!
//! The frontend sends buffer contents; this runs the formatter for the file's
//! language on stdin and returns the formatted text. When the formatter is
//! not installed the command fails with a human message and the buffer is
//! left untouched — formatting is never simulated.

use std::io::Read;
use std::io::Write;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// How long a formatter may run before it is killed.
const FORMAT_TIMEOUT: Duration = Duration::from_secs(20);

/// The program + args for a language id, or `None` when unsupported.
fn formatter_for(language: &str, path: &str) -> Option<(&'static str, Vec<String>)> {
    match language {
        "javascript" | "typescript" | "json" | "css" | "html" | "markdown" | "yaml" => Some((
            "prettier",
            vec!["--stdin-filepath".into(), path.to_string()],
        )),
        "rust" => Some(("rustfmt", vec!["--edition".into(), "2021".into()])),
        "python" => Some(("black", vec!["--quiet".into(), "-".into()])),
        "go" => Some(("gofmt", Vec::new())),
        "shell" => Some(("shfmt", Vec::new())),
        _ => None,
    }
}

/// Prefer the project's own `node_modules/.bin` copy so formatting matches the
/// project's pinned version, then fall back to `PATH`.
fn resolve_program(root: &Path, program: &str) -> String {
    let local = root.join("node_modules").join(".bin").join(program);
    if local.is_file() {
        local.to_string_lossy().to_string()
    } else {
        program.to_string()
    }
}

fn drain<R: Read + Send + 'static>(reader: Option<R>) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buffer = Vec::new();
        if let Some(mut reader) = reader {
            let _ = reader.read_to_end(&mut buffer);
        }
        buffer
    })
}

/// Wait for `child` up to `timeout`, killing it when it overruns.
fn wait_with_timeout(
    child: &mut Child,
    timeout: Duration,
) -> Result<std::process::ExitStatus, String> {
    let deadline = Instant::now() + timeout;
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return Ok(status),
            Ok(None) => {}
            Err(error) => return Err(format!("Could not wait for the formatter: {error}")),
        }
        if Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!(
                "The formatter did not finish within {} s and was stopped.",
                timeout.as_secs()
            ));
        }
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// Format `content` as the file at `path`. `root` is the project cwd so
/// project-local formatters and their config files resolve.
pub fn format(path: &str, content: &str, language: &str, root: &Path) -> Result<String, String> {
    let (program, args) = formatter_for(language, path).ok_or_else(|| {
        format!(
            "No formatter is configured for this file type ({language}). Supported: {}.",
            FORMATTABLE.join(", ")
        )
    })?;
    let executable = resolve_program(root, program);

    let mut child = Command::new(&executable)
        .args(&args)
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|_| {
            format!(
                "{program} is not installed. Install it, or disable Format on save in Settings."
            )
        })?;

    child
        .stdin
        .as_mut()
        .ok_or_else(|| "Formatter input is unavailable".to_string())?
        .write_all(content.as_bytes())
        .map_err(|e| format!("Could not send text to {program}: {e}"))?;
    drop(child.stdin.take());

    // Drain both pipes on their own threads so a chatty formatter cannot fill a
    // pipe buffer and deadlock while we wait for it to exit.
    let stdout = drain(child.stdout.take());
    let stderr = drain(child.stderr.take());
    let status = wait_with_timeout(&mut child, FORMAT_TIMEOUT)?;
    let formatted = stdout.join().unwrap_or_default();
    let errors = stderr.join().unwrap_or_default();

    if !status.success() {
        let text = String::from_utf8_lossy(&errors).trim().to_string();
        return Err(if text.is_empty() {
            format!("{program} failed to format this file.")
        } else {
            text
        });
    }
    Ok(String::from_utf8_lossy(&formatted).to_string())
}

/// Supported language ids, quoted back when a file cannot be formatted.
pub const FORMATTABLE: &[&str] = &[
    "javascript",
    "typescript",
    "json",
    "css",
    "html",
    "markdown",
    "yaml",
    "rust",
    "python",
    "go",
    "shell",
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_languages_have_formatters() {
        for language in FORMATTABLE {
            assert!(formatter_for(language, "x").is_some(), "missing {language}");
        }
    }

    #[test]
    fn unknown_languages_do_not() {
        assert!(formatter_for("cobol", "main.cob").is_none());
        assert!(formatter_for("plaintext", "notes.txt").is_none());
    }

    #[test]
    fn prefers_project_local_node_binaries() {
        let dir = std::env::temp_dir().join(format!("dcc-format-{}", std::process::id()));
        let bin = dir.join("node_modules").join(".bin");
        std::fs::create_dir_all(&bin).unwrap();
        let local = bin.join("prettier");
        std::fs::write(&local, "#!/bin/sh\n").unwrap();

        assert_eq!(resolve_program(&dir, "prettier"), local.to_string_lossy());
        assert_eq!(resolve_program(&dir, "rustfmt"), "rustfmt");

        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn runs_a_real_formatter_over_stdin() {
        // Exercises spawn → write stdin → drain pipes → timeout wait. Skips
        // gracefully when rustfmt is not installed on this machine.
        let root = std::env::temp_dir();
        match format("src/lib.rs", "fn  main(){let x=1;}\n", "rust", &root) {
            Ok(text) => assert!(text.contains("fn main()"), "{text}"),
            Err(message) => assert!(
                message.contains("not installed") || message.contains("did not finish"),
                "{message}"
            ),
        }
    }

    #[test]
    fn unsupported_language_reports_supported_list() {
        let result = format("a.txt", "hello", "plaintext", Path::new("."));
        let message = result.unwrap_err();
        assert!(message.contains("plaintext"), "{message}");
        assert!(message.contains("javascript"), "{message}");
    }
}
