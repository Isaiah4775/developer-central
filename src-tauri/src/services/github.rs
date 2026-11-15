//! GitHub access through the user's own `gh` CLI. Credentials stay in `gh`'s
//! keychain, so the app never stores a token. Arguments are passed directly to
//! the process (no shell), and output is parsed as JSON.

use serde::{Deserialize, Serialize};
use std::path::Path;
use std::process::Command;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubItem {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub url: String,
    pub author: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GitHubStatus {
    pub installed: bool,
    pub authenticated: bool,
    pub message: String,
}

#[derive(Deserialize)]
struct RawAuthor {
    login: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawItem {
    number: u64,
    title: String,
    state: String,
    url: String,
    author: Option<RawAuthor>,
    updated_at: String,
}

impl From<RawItem> for GitHubItem {
    fn from(raw: RawItem) -> Self {
        GitHubItem {
            number: raw.number,
            title: raw.title,
            state: raw.state,
            url: raw.url,
            author: raw.author.map(|a| a.login).unwrap_or_default(),
            updated_at: raw.updated_at,
        }
    }
}

fn gh(root: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("gh")
        .args(args)
        .current_dir(root)
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("GH_PROMPT_DISABLED", "1")
        .output()
        .map_err(|error| format!("Could not run gh: {error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let message = stderr.trim();
        return Err(if message.is_empty() {
            "gh exited with an error".into()
        } else {
            message.to_string()
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

pub fn status(root: &Path) -> GitHubStatus {
    if Command::new("gh").arg("--version").output().is_err() {
        return GitHubStatus {
            installed: false,
            authenticated: false,
            message: "Install the GitHub CLI (gh) to use pull requests and issues here.".into(),
        };
    }
    match gh(root, &["auth", "status"]) {
        Ok(_) => GitHubStatus {
            installed: true,
            authenticated: true,
            message: "Signed in to GitHub.".into(),
        },
        Err(error) => GitHubStatus {
            installed: true,
            authenticated: false,
            message: error,
        },
    }
}

const FIELDS: &str = "number,title,state,url,author,updatedAt";

fn parse_items(raw: &str) -> Result<Vec<GitHubItem>, String> {
    let items: Vec<RawItem> = serde_json::from_str(raw)
        .map_err(|error| format!("Could not read GitHub's reply: {error}"))?;
    Ok(items.into_iter().map(GitHubItem::from).collect())
}

pub fn pull_requests(root: &Path) -> Result<Vec<GitHubItem>, String> {
    let raw = gh(
        root,
        &["pr", "list", "--limit", "30", "--json", FIELDS],
    )?;
    parse_items(&raw)
}

pub fn issues(root: &Path) -> Result<Vec<GitHubItem>, String> {
    let raw = gh(
        root,
        &["issue", "list", "--limit", "30", "--json", FIELDS],
    )?;
    parse_items(&raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_pull_request_list() {
        let raw = r#"[{"number":7,"title":"Add merge","state":"OPEN","url":"https://github.com/o/r/pull/7","author":{"login":"isaiah"},"updatedAt":"2026-01-01T00:00:00Z"}]"#;
        let items = parse_items(raw).expect("valid json");
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].number, 7);
        assert_eq!(items[0].author, "isaiah");
    }

    #[test]
    fn missing_author_becomes_empty() {
        let raw = r#"[{"number":1,"title":"t","state":"OPEN","url":"u","author":null,"updatedAt":"x"}]"#;
        let items = parse_items(raw).expect("valid json");
        assert_eq!(items[0].author, "");
    }
}
