use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

const DEFAULT_TIMEOUT_SECS: u64 = 120;
const TIMEOUT_ENV: &str = "DCC_DIAGNOSTICS_TIMEOUT_SECS";

fn diagnostics_timeout() -> Duration {
    timeout_from_env(std::env::var(TIMEOUT_ENV).ok().as_deref())
}

fn timeout_from_env(raw: Option<&str>) -> Duration {
    let seconds = raw
        .and_then(|value| value.trim().parse::<u64>().ok())
        .unwrap_or(DEFAULT_TIMEOUT_SECS)
        .clamp(5, 3600);
    Duration::from_secs(seconds)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub severity: String,
    pub path: Option<String>,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub message: String,
    pub source: String,
}

fn terminate(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        libc::killpg(child.id() as i32, libc::SIGKILL);
    }

    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    let _ = child.kill();
    let _ = child.wait();
}

fn run_with_timeout(root: &Path, program: &str, args: &[&str], timeout: Duration) -> (String, i32) {
    let mut command = Command::new(program);
    command
        .args(args)
        .current_dir(root)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }

    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => return (format!("Could not run {program}: {error}"), -1),
    };
    let mut stdout = child.stdout.take().expect("stdout is piped");
    let mut stderr = child.stderr.take().expect("stderr is piped");
    let stdout_reader = thread::spawn(move || {
        use std::io::Read;
        let mut bytes = Vec::new();
        let _ = stdout.read_to_end(&mut bytes);
        String::from_utf8_lossy(&bytes).into_owned()
    });
    let stderr_reader = thread::spawn(move || {
        use std::io::Read;
        let mut bytes = Vec::new();
        let _ = stderr.read_to_end(&mut bytes);
        String::from_utf8_lossy(&bytes).into_owned()
    });

    let deadline = Instant::now() + timeout;
    let (code, timed_out) = loop {
        match child.try_wait() {
            Ok(Some(status)) => break (status.code().unwrap_or(-1), false),
            Ok(None) if Instant::now() < deadline => thread::sleep(Duration::from_millis(20)),
            Ok(None) => {
                terminate(&mut child);
                break (-1, true);
            }
            Err(error) => {
                terminate(&mut child);
                let mut output = format!("Could not wait for {program}: {error}");
                if let Ok(stdout) = stdout_reader.join() {
                    if !stdout.is_empty() {
                        output.push('\n');
                        output.push_str(&stdout);
                    }
                }
                if let Ok(stderr) = stderr_reader.join() {
                    if !stderr.is_empty() {
                        output.push('\n');
                        output.push_str(&stderr);
                    }
                }
                return (output, -1);
            }
        }
    };

    let mut text = stdout_reader.join().unwrap_or_default();
    let stderr = stderr_reader.join().unwrap_or_default();
    if !stderr.is_empty() {
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&stderr);
    }
    if timed_out {
        if !text.is_empty() {
            text.push('\n');
        }
        text.push_str(&format!(
            "{program} timed out after {timeout:?}; the process was terminated."
        ));
    }
    (text, code)
}

fn run(root: &Path, program: &str, args: &[&str]) -> (String, i32) {
    run_with_timeout(root, program, args, diagnostics_timeout())
}

fn parse_location(raw: &str) -> (Option<String>, Option<u32>, Option<u32>, String) {
    let Some(open) = raw.find('(') else {
        return (None, None, None, raw.trim().to_string());
    };
    let Some(close) = raw[open..].find(')') else {
        return (None, None, None, raw.trim().to_string());
    };
    let location = &raw[open + 1..open + close];
    let mut parts = location.split(',');
    let line = parts.next().and_then(|value| value.parse().ok());
    let column = parts.next().and_then(|value| value.parse().ok());
    let path = raw[..open].trim().to_string();
    let message = raw[open + close + 1..]
        .trim_start_matches(':')
        .trim()
        .to_string();
    (Some(path), line, column, message)
}

fn parse_output(output: &str, source: &str, code: i32) -> Vec<Problem> {
    let mut problems = Vec::new();
    for line in output
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
    {
        if line.starts_with("Found ") || line.starts_with("Checking ") || line == "Finished" {
            continue;
        }
        let is_error = line.contains(" error") || line.starts_with("error") || code != 0;
        let (path, line_number, column, message) = if line.contains('(') {
            parse_location(line)
        } else {
            (None, None, None, line.to_string())
        };
        problems.push(Problem {
            severity: if is_error { "error" } else { "warning" }.into(),
            path,
            line: line_number,
            column,
            message,
            source: source.into(),
        });
        if problems.len() >= 200 {
            break;
        }
    }
    problems
}

fn node_command(root: &Path) -> Option<(&'static str, Vec<&'static str>)> {
    let package = root.join("package.json");
    let text = std::fs::read_to_string(package).ok()?;
    let value: serde_json::Value = serde_json::from_str(&text).ok()?;
    let scripts = value.get("scripts")?.as_object()?;
    if scripts.contains_key("typecheck") {
        Some(("npm", vec!["run", "typecheck"]))
    } else if scripts.contains_key("lint") {
        Some(("npm", vec!["run", "lint"]))
    } else {
        None
    }
}

pub fn diagnose(root: &Path) -> Vec<Problem> {
    let (program, args, source) = if let Some((program, args)) = node_command(root) {
        (program, args, "TypeScript/Node")
    } else if root.join("Cargo.toml").is_file() {
        ("cargo", vec!["check"], "Rust")
    } else if root.join("pyproject.toml").is_file() || root.join("requirements.txt").is_file() {
        if cfg!(windows) {
            ("python", vec!["-m", "compileall", "-q", "."], "Python")
        } else {
            ("python3", vec!["-m", "compileall", "-q", "."], "Python")
        }
    } else {
        return vec![Problem {
            severity: "info".into(),
            path: None,
            line: None,
            column: None,
            message: "No supported typecheck, lint, or compile command was found.".into(),
            source: "Developer Central".into(),
        }];
    };
    let (output, code) = run(root, program, &args);
    if output.trim().is_empty() && code == 0 {
        return Vec::new();
    }
    parse_output(&output, source, code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_typescript_location() {
        let problems = parse_output("src/main.ts(4,8): error TS2322: bad type", "TypeScript", 1);
        assert_eq!(problems[0].path.as_deref(), Some("src/main.ts"));
        assert_eq!(problems[0].line, Some(4));
        assert_eq!(problems[0].column, Some(8));
    }

    #[test]
    fn diagnostics_timeout_is_clamped() {
        assert_eq!(timeout_from_env(Some("1")), Duration::from_secs(5));
        assert_eq!(timeout_from_env(Some("240")), Duration::from_secs(240));
        assert_eq!(timeout_from_env(Some("99999")), Duration::from_secs(3600));
        assert_eq!(
            timeout_from_env(Some("invalid")),
            Duration::from_secs(DEFAULT_TIMEOUT_SECS)
        );
        assert_eq!(
            timeout_from_env(None),
            Duration::from_secs(DEFAULT_TIMEOUT_SECS)
        );
    }

    #[cfg(unix)]
    #[test]
    fn timed_out_diagnostics_are_reported() {
        let started = Instant::now();
        let (output, code) = run_with_timeout(
            Path::new("/"),
            "sh",
            &["-c", "sleep 10"],
            Duration::from_millis(100),
        );
        assert_eq!(code, -1);
        assert!(output.contains("timed out after 100ms"));
        assert!(started.elapsed() < Duration::from_secs(2));
    }
}
