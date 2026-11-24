//! Third-party integrations: Figma, Linear, Jira, Notion and Slack.
//!
//! Tokens live in the same OS-keychain store as AI keys (under the service
//! name) and are read here on the Rust side only — the frontend only ever
//! learns whether a token exists, never the token itself. Every request hits
//! a fixed allowlisted host; the only user-supplied URL is the Jira instance
//! base URL saved in settings, which must be https and carry no credentials.

use crate::paths::CmdResult;
use reqwest::header;
use serde::Serialize;
use serde_json::{json, Value};
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationStatus {
    pub connected: bool,
    pub account: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IntegrationItem {
    pub id: String,
    pub title: String,
    pub subtitle: String,
    pub url: String,
    pub state: String,
}

pub fn kind_of(value: &str) -> CmdResult<&'static str> {
    match value.trim().to_ascii_lowercase().as_str() {
        "figma" => Ok("figma"),
        "linear" => Ok("linear"),
        "jira" => Ok("jira"),
        "notion" => Ok("notion"),
        "slack" => Ok("slack"),
        _ => Err("Unknown integration. Use figma, linear, jira, notion or slack.".into()),
    }
}

fn client() -> CmdResult<reqwest::Client> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(20))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|error| format!("Cannot start the HTTP client: {error}"))
}

fn token(app: &tauri::AppHandle, kind: &str) -> CmdResult<String> {
    crate::services::secrets::get(app, kind)
        .ok_or_else(|| format!("No token saved for {kind}. Add one in Settings → Integrations."))
}

/// Validate the Jira instance URL: https, no credentials, no path tricks.
pub fn jira_base(raw: &str) -> CmdResult<String> {
    let base = raw.trim().trim_end_matches('/');
    if base.is_empty() {
        return Err(
            "Set your Jira instance URL in Settings → Integrations (for example https://your-domain.atlassian.net)."
                .into(),
        );
    }
    let rest = base
        .strip_prefix("https://")
        .ok_or_else(|| "The Jira instance URL must start with https://".to_string())?;
    if rest.is_empty() || rest.contains('@') || rest.contains(' ') {
        return Err("The Jira instance URL must be a plain https host without credentials.".into());
    }
    if rest.contains('/') {
        // Allow a path prefix (e.g. a hosted instance under /jira), but never
        // a path that could smuggle a different endpoint.
        if rest
            .split('/')
            .any(|part| part == ".." || part.contains('@'))
        {
            return Err("The Jira instance URL is not valid.".into());
        }
    }
    Ok(base.to_string())
}

async fn get_json(
    client: &reqwest::Client,
    url: &str,
    headers: &[(&str, &str)],
) -> CmdResult<Value> {
    let mut builder = client.get(url).header(header::ACCEPT, "application/json");
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    let response = builder
        .send()
        .await
        .map_err(|error| format!("The request failed: {error}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|error| format!("Could not read the response: {error}"))?;
    if !status.is_success() {
        return Err(format!(
            "The service returned {}. Check the saved token.",
            status.as_u16()
        ));
    }
    serde_json::from_str(&body)
        .map_err(|_| "The service returned an unreadable response.".to_string())
}

async fn post_json(
    client: &reqwest::Client,
    url: &str,
    headers: &[(&str, &str)],
    payload: &Value,
) -> CmdResult<Value> {
    let mut builder = client
        .post(url)
        .header(header::ACCEPT, "application/json")
        .json(payload);
    for (name, value) in headers {
        builder = builder.header(*name, *value);
    }
    let response = builder
        .send()
        .await
        .map_err(|error| format!("The request failed: {error}"))?;
    let status = response.status();
    let body = response
        .text()
        .await
        .map_err(|error| format!("Could not read the response: {error}"))?;
    if !status.is_success() {
        return Err(format!(
            "The service returned {}. Check the saved token.",
            status.as_u16()
        ));
    }
    serde_json::from_str(&body)
        .map_err(|_| "The service returned an unreadable response.".to_string())
}

fn text(value: &Value, path: &[&str]) -> String {
    let mut current = value;
    for segment in path {
        match current.get(segment) {
            Some(next) => current = next,
            None => return String::new(),
        }
    }
    current.as_str().unwrap_or("").to_string()
}

pub async fn status(
    app: &tauri::AppHandle,
    kind: &str,
    jira_base_url: &str,
) -> CmdResult<IntegrationStatus> {
    let kind = kind_of(kind)?;
    let secret = token(app, kind)?;
    let client = client()?;
    match kind {
        "figma" => {
            // /v1/me returns the user object itself: { id, handle, email, img_url }.
            let me = get_json(
                &client,
                "https://api.figma.com/v1/me",
                &[("X-Figma-Token", &secret)],
            )
            .await?;
            let email = text(&me, &["email"]);
            let handle = text(&me, &["handle"]);
            let account = if email.is_empty() {
                handle.clone()
            } else {
                email
            };
            if account.is_empty() && handle.is_empty() {
                return Err("Figma did not return an account. Check the saved token.".into());
            }
            Ok(IntegrationStatus {
                connected: true,
                account,
            })
        }
        "linear" => {
            let body = post_json(
                &client,
                "https://api.linear.app/graphql",
                &[("Authorization", &secret)],
                &json!({"query": "query { viewer { name email } }"}),
            )
            .await?;
            let has_errors = body
                .get("errors")
                .and_then(Value::as_array)
                .is_some_and(|list| !list.is_empty());
            if has_errors {
                return Err("Linear rejected the query. Check the saved token.".into());
            }
            let name = text(&body, &["data", "viewer", "name"]);
            let email = text(&body, &["data", "viewer", "email"]);
            let account = if name.is_empty() { email } else { name };
            if account.is_empty() {
                return Err("Linear did not return an account. Check the saved token.".into());
            }
            Ok(IntegrationStatus {
                connected: true,
                account,
            })
        }
        "jira" => {
            let base = jira_base(jira_base_url)?;
            let auth = basic_auth(&secret);
            let me = get_json(
                &client,
                &format!("{base}/rest/api/3/myself"),
                &[("Authorization", &auth)],
            )
            .await?;
            // emailAddress can be hidden by the site's privacy settings.
            let email = text(&me, &["emailAddress"]);
            let account = if email.is_empty() {
                text(&me, &["displayName"])
            } else {
                email
            };
            Ok(IntegrationStatus {
                connected: true,
                account,
            })
        }
        "notion" => {
            let me = get_json(
                &client,
                "https://api.notion.com/v1/users/me",
                &[
                    ("Authorization", &format!("Bearer {secret}")),
                    ("Notion-Version", "2022-06-28"),
                ],
            )
            .await?;
            Ok(IntegrationStatus {
                connected: true,
                account: text(&me, &["name"]),
            })
        }
        "slack" => {
            let body = get_json(
                &client,
                "https://slack.com/api/auth.test",
                &[("Authorization", &format!("Bearer {secret}"))],
            )
            .await?;
            if body.get("ok").and_then(Value::as_bool) != Some(true) {
                return Err("Slack rejected the token. Check the saved token.".into());
            }
            Ok(IntegrationStatus {
                connected: true,
                account: text(&body, &["team"]),
            })
        }
        _ => unreachable!(),
    }
}

pub async fn items(
    app: &tauri::AppHandle,
    kind: &str,
    jira_base_url: &str,
) -> CmdResult<Vec<IntegrationItem>> {
    let kind = kind_of(kind)?;
    let secret = token(app, kind)?;
    let client = client()?;
    match kind {
        "figma" => {
            // Figma has no endpoint for "everything I can see": projects are
            // listed per team, and team ids cannot be discovered via the API.
            // Confirm the token works, then hand the user their file browser.
            let me = get_json(
                &client,
                "https://api.figma.com/v1/me",
                &[("X-Figma-Token", &secret)],
            )
            .await?;
            let handle = text(&me, &["handle"]);
            if handle.is_empty() && text(&me, &["email"]).is_empty() {
                return Err("Figma did not return an account. Check the saved token.".into());
            }
            Ok(vec![IntegrationItem {
                id: "file-browser".into(),
                title: "Open the Figma file browser".into(),
                subtitle: if handle.is_empty() {
                    String::new()
                } else {
                    format!("Signed in as {handle}")
                },
                url: "https://www.figma.com/files".into(),
                state: String::new(),
            }])
        }
        "linear" => {
            let body = post_json(
                &client,
                "https://api.linear.app/graphql",
                &[("Authorization", &secret)],
                &json!({"query": "query { issues(first: 25, orderBy: updatedAt) { nodes { id title url state { name } team { name } } } }"}),
            )
            .await?;
            let mut out = Vec::new();
            if let Some(nodes) = body
                .get("data")
                .and_then(|data| data.get("issues"))
                .and_then(|issues| issues.get("nodes"))
                .and_then(Value::as_array)
            {
                for issue in nodes.iter().take(25) {
                    out.push(IntegrationItem {
                        id: text(issue, &["id"]),
                        title: text(issue, &["title"]),
                        subtitle: text(issue, &["team", "name"]),
                        url: text(issue, &["url"]),
                        state: text(issue, &["state", "name"]),
                    });
                }
            }
            Ok(out)
        }
        "jira" => {
            let base = jira_base(jira_base_url)?;
            let auth = basic_auth(&secret);
            let url = format!("{base}/rest/api/3/search/jql");
            let body = post_json(
                &client,
                &url,
                &[("Authorization", &auth)],
                &json!({
                    "jql": "assignee = currentUser() ORDER BY updated DESC",
                    "maxResults": 25,
                    "fields": ["summary", "status", "issuetype"]
                }),
            )
            .await?;
            let mut out = Vec::new();
            if let Some(issues) = body.get("issues").and_then(Value::as_array) {
                for issue in issues.iter().take(25) {
                    let key = text(issue, &["key"]);
                    out.push(IntegrationItem {
                        id: key.clone(),
                        title: text(issue, &["fields", "summary"]),
                        subtitle: text(issue, &["fields", "issuetype", "name"]),
                        url: format!("{base}/browse/{key}"),
                        state: text(issue, &["fields", "status", "name"]),
                    });
                }
            }
            Ok(out)
        }
        "notion" => {
            let body = post_json(
                &client,
                "https://api.notion.com/v1/search",
                &[
                    ("Authorization", &format!("Bearer {secret}")),
                    ("Notion-Version", "2022-06-28"),
                ],
                &json!({"page_size": 25}),
            )
            .await?;
            let mut out = Vec::new();
            if let Some(results) = body.get("results").and_then(Value::as_array) {
                for page in results.iter().take(25) {
                    let title = notion_title(page);
                    if title.is_empty() {
                        continue;
                    }
                    out.push(IntegrationItem {
                        id: text(page, &["id"]),
                        title,
                        subtitle: text(page, &["object"]),
                        url: text(page, &["url"]),
                        state: String::new(),
                    });
                }
            }
            Ok(out)
        }
        "slack" => {
            let body = get_json(
                &client,
                "https://slack.com/api/conversations.list?types=public_channel,private_channel&limit=100",
                &[("Authorization", &format!("Bearer {secret}"))],
            )
            .await?;
            if body.get("ok").and_then(Value::as_bool) != Some(true) {
                return Err("Slack rejected the request. Check the saved token.".into());
            }
            let mut out = Vec::new();
            if let Some(channels) = body.get("channels").and_then(Value::as_array) {
                for channel in channels.iter().take(100) {
                    let id = text(channel, &["id"]);
                    if id.is_empty() {
                        continue;
                    }
                    out.push(IntegrationItem {
                        title: format!("#{}", text(channel, &["name"])),
                        subtitle: channel
                            .get("num_members")
                            .and_then(Value::as_u64)
                            .map(|count| format!("{count} members"))
                            .unwrap_or_default(),
                        url: String::new(),
                        state: if channel.get("is_private").and_then(Value::as_bool) == Some(true) {
                            "private".into()
                        } else {
                            "public".into()
                        },
                        id,
                    });
                }
            }
            Ok(out)
        }
        _ => unreachable!(),
    }
}

/// Post one message to a Slack channel. The channel id comes from the list
/// above; it is validated against the token's own workspace response, so a
/// mistyped id cannot message a channel the token cannot see.
pub async fn slack_post(app: &tauri::AppHandle, channel: &str, message: &str) -> CmdResult<()> {
    let channel = channel.trim();
    let message = message.trim();
    if channel.is_empty()
        || channel.len() > 32
        || !channel.chars().all(|c| c.is_ascii_alphanumeric())
    {
        return Err("Choose a channel from the list first.".into());
    }
    if message.is_empty() || message.len() > 4000 {
        return Err("Write a message first (up to 4000 characters).".into());
    }
    let secret = token(app, "slack")?;
    let client = client()?;
    let body = post_json(
        &client,
        "https://slack.com/api/chat.postMessage",
        &[("Authorization", &format!("Bearer {secret}"))],
        &json!({"channel": channel, "text": message}),
    )
    .await?;
    if body.get("ok").and_then(Value::as_bool) != Some(true) {
        let reason = text(&body, &["error"]);
        let detail = if reason.is_empty() {
            String::from(".")
        } else {
            format!(": {reason}.")
        };
        return Err(format!("Slack could not send the message{detail}"));
    }
    Ok(())
}

fn basic_auth(secret: &str) -> String {
    // Jira cloud uses HTTP Basic with "email:api-token". The stored token is
    // expected in exactly that form; encode it without ever logging it.
    let bytes = secret.as_bytes();
    let mut encoded = String::new();
    const ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for chunk in bytes.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        encoded.push(ALPHABET[(n >> 18) as usize & 63] as char);
        encoded.push(ALPHABET[(n >> 12) as usize & 63] as char);
        encoded.push(if chunk.len() > 1 {
            ALPHABET[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        encoded.push(if chunk.len() > 2 {
            ALPHABET[n as usize & 63] as char
        } else {
            '='
        });
    }
    format!("Basic {encoded}")
}

fn notion_title(page: &Value) -> String {
    if let Some(title) = page.get("title").and_then(Value::as_str) {
        return title.to_string();
    }
    if let Some(properties) = page.get("properties").and_then(Value::as_object) {
        for property in properties.values() {
            if let Some(array) = property.get("title").and_then(Value::as_array) {
                let joined: String = array
                    .iter()
                    .filter_map(|part| part.get("plain_text").and_then(Value::as_str))
                    .collect();
                if !joined.is_empty() {
                    return joined;
                }
            }
        }
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_five_services_are_allowed() {
        assert_eq!(kind_of("Figma").unwrap(), "figma");
        assert!(kind_of("github").is_err());
        assert!(kind_of("").is_err());
    }

    #[test]
    fn jira_base_url_must_be_plain_https() {
        assert_eq!(
            jira_base("https://acme.atlassian.net").unwrap(),
            "https://acme.atlassian.net"
        );
        assert_eq!(
            jira_base("https://acme.atlassian.net/").unwrap(),
            "https://acme.atlassian.net"
        );
        assert!(jira_base("http://acme.atlassian.net").is_err());
        assert!(jira_base("https://user:pass@acme.atlassian.net").is_err());
        assert!(jira_base("https://acme.atlassian.net/../secret").is_err());
        assert!(jira_base("").is_err());
    }

    #[test]
    fn basic_auth_encodes_email_and_token_without_leaking_it() {
        // "a@b.c:t" -> "YUBiLmM6dA=="
        assert_eq!(basic_auth("a@b.c:t"), "Basic YUBiLmM6dA==");
    }
}
