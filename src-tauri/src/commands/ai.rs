//! AI commands: credentials, streaming and cancellation.
//!
//! The API key is fetched here from the credential store and never crosses back
//! to the frontend. Streaming is fire-and-forget: the command returns at once and
//! the reply arrives as `ai://delta`, `ai://usage`, `ai://done` or `ai://error`.

use crate::ai::{self, cancel, ChatPayload, ProviderKind, StreamEvent};
use crate::paths::CmdResult;
use crate::services::secrets;
use serde::Serialize;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DeltaEvent {
    request_id: String,
    text: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UsageEvent {
    request_id: String,
    input_tokens: u64,
    output_tokens: u64,
    cached_tokens: u64,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DoneEvent {
    request_id: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ErrorEvent {
    request_id: String,
    message: String,
}

#[tauri::command]
pub fn ai_secret_set(app: AppHandle, provider_id: String, key: String) -> CmdResult<()> {
    secrets::set(&app, &provider_id, &key)
}

/// Only presence is reported: the key itself is never handed to the UI.
#[tauri::command]
pub fn ai_secret_status(app: AppHandle, provider_id: String) -> bool {
    secrets::get(&app, &provider_id).is_some()
}

#[tauri::command]
pub fn ai_secret_clear(app: AppHandle, provider_id: String) -> CmdResult<()> {
    secrets::clear(&app, &provider_id)
}

#[tauri::command]
pub fn ai_cancel(request_id: String) {
    cancel::cancel(&request_id);
}

#[tauri::command]
pub async fn ai_stream(app: AppHandle, request_id: String, payload: ChatPayload) -> CmdResult<()> {
    let api_key = secrets::get(&app, &payload.provider_id).ok_or_else(|| {
        "No API key saved for this provider. Add one in Settings → AI providers.".to_string()
    })?;
    let request = ai::build_request(&payload, &api_key)?;
    let kind = ProviderKind::parse(&payload.kind);

    let cancelled = cancel::begin(&request_id);
    let handle = app.clone();
    let id = request_id.clone();

    tauri::async_runtime::spawn(async move {
        let outcome = run_stream(&handle, &id, kind, request, cancelled).await;
        match outcome {
            Ok(()) => {
                let _ = handle.emit(
                    "ai://done",
                    DoneEvent {
                        request_id: id.clone(),
                    },
                );
            }
            Err(message) => {
                let _ = handle.emit(
                    "ai://error",
                    ErrorEvent {
                        request_id: id.clone(),
                        message,
                    },
                );
            }
        }
        cancel::finish(&id);
    });

    Ok(())
}

async fn run_stream(
    app: &AppHandle,
    request_id: &str,
    kind: ProviderKind,
    request: ai::HttpRequest,
    cancelled: Arc<AtomicBool>,
) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .build()
        .map_err(|error| format!("Cannot start the HTTP client: {error}"))?;

    let mut builder = client.post(&request.url);
    for (name, value) in &request.headers {
        builder = builder.header(name, value);
    }

    let response = builder
        .json(&request.body)
        .send()
        .await
        .map_err(|error| network_error(&error))?;

    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        return Err(http_error(status.as_u16(), &body));
    }

    let emit_handle = app.clone();
    let emit_id = request_id.to_string();
    let mut emit = move |event: StreamEvent, text: String| match event {
        StreamEvent::Delta => {
            let _ = emit_handle.emit(
                "ai://delta",
                DeltaEvent {
                    request_id: emit_id.clone(),
                    text,
                },
            );
        }
        StreamEvent::Usage(usage) => {
            let _ = emit_handle.emit(
                "ai://usage",
                UsageEvent {
                    request_id: emit_id.clone(),
                    input_tokens: usage.input_tokens,
                    output_tokens: usage.output_tokens,
                    cached_tokens: usage.cached_tokens,
                },
            );
        }
        StreamEvent::Finished => {}
    };

    ai::consume_stream(kind, response.bytes_stream(), cancelled, &mut emit).await
}

fn network_error(error: &reqwest::Error) -> String {
    if error.is_timeout() {
        "The provider took too long to respond.".to_string()
    } else if error.is_connect() {
        format!("Cannot reach the provider: {error}")
    } else {
        format!("Request failed: {error}")
    }
}

fn http_error(status: u16, body: &str) -> String {
    match status {
        401 | 403 => format!(
            "The provider rejected the API key (HTTP {status}). Check the key in Settings → AI providers."
        ),
        404 => {
            "The model or endpoint was not found (HTTP 404). Check the model name and base URL."
                .to_string()
        }
        429 => "The provider is rate limiting requests (HTTP 429). Try again shortly.".to_string(),
        _ if status >= 500 => {
            format!("The provider had a server error (HTTP {status}). Try again.")
        }
        _ => {
            let detail: String = body.chars().take(300).collect();
            format!("The provider returned HTTP {status}: {detail}")
        }
    }
}

#[cfg(test)]
mod tests {
    use super::http_error;

    #[test]
    fn auth_errors_mention_the_key_not_the_body() {
        let message = http_error(401, "{\"error\":\"bad key sk-secret\"}");
        assert!(message.contains("API key"));
        assert!(!message.contains("sk-secret"));
    }

    #[test]
    fn server_errors_are_friendly_and_truncated() {
        assert!(http_error(503, "").contains("server error"));
        let long = http_error(418, &"x".repeat(1000));
        assert!(long.chars().count() < 340);
    }
}
