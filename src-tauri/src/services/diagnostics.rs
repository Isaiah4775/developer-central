use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub severity: String,
    pub code: Option<String>,
    pub path: Option<String>,
    pub line: Option<u32>,
    pub column: Option<u32>,
    pub message: String,
    pub source: String,
}

fn run(root: &Path, program: &str, args: &[&str]) -> (String, i32) {
    let output = Command::new(program).args(args).current_dir(root).output();
    match output {
        Ok(output) => {
            let mut text = String::from_utf8_lossy(&output.stdout).to_string();
            let stderr = String::from_utf8_lossy(&output.stderr);
            if !stderr.is_empty() {
                if !text.is_empty() {
                    text.push('\n');
                }
                text.push_str(&stderr);
            }
            (text, output.status.code().unwrap_or(-1))
        }
        Err(error) => (format!("Could not run {program}: {error}"), -1),
    }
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

fn diagnostic_code(message: &str) -> Option<String> {
    message
        .split(|character: char| !character.is_ascii_alphanumeric())
        .find(|token| {
            let letters = token
                .chars()
                .take_while(|character| character.is_ascii_uppercase())
                .count();
            let digits = token.chars().skip(letters).count();
            (1..=4).contains(&letters)
                && digits >= 2
                && token
                    .chars()
                    .all(|character| character.is_ascii_uppercase() || character.is_ascii_digit())
        })
        .map(str::to_string)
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
        let diagnostic_code = diagnostic_code(&message);
        problems.push(Problem {
            severity: if is_error { "error" } else { "warning" }.into(),
            code: diagnostic_code,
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
            code: None,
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
        assert_eq!(problems[0].code.as_deref(), Some("TS2322"));
    }

    #[test]
    fn parses_rust_error_codes() {
        let problems = parse_output("error[E0308]: mismatched types", "Rust", 1);
        assert_eq!(problems[0].code.as_deref(), Some("E0308"));
    }
}
