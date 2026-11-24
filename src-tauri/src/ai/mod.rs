//! Provider-agnostic AI transport.
//!
//! One request shape goes in and one stream of events comes out. Vendors are
//! selected by `kind` and translated here, so the rest of the application never
//! branches on a provider — adding one is a new arm in two functions.

pub mod cancel;
pub mod sse;

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sse::SseBuffer;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

pub const ANTHROPIC_VERSION: &str = "2023-06-01";
pub const DEFAULT_MAX_TOKENS: u32 = 2048;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProviderKind {
    /// OpenAI and every compatible API: OpenAI, DeepSeek, OpenRouter, custom.
    OpenAi,
    Anthropic,
    Google,
}

impl ProviderKind {
    pub fn parse(raw: &str) -> Self {
        match raw.trim() {
            "anthropic" => Self::Anthropic,
            "google" => Self::Google,
            _ => Self::OpenAi,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

/// What the UI sends for one completion. The API key is deliberately absent:
/// the backend reads it from the credential store so it never enters settings.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatPayload {
    pub provider_id: String,
    pub kind: String,
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub system: String,
    pub messages: Vec<ChatMessage>,
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
    #[serde(default)]
    pub temperature: Option<f32>,
}

fn default_max_tokens() -> u32 {
    DEFAULT_MAX_TOKENS
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cached_tokens: u64,
}

impl Usage {
    /// Providers report usage at different moments (Anthropic sends input first
    /// and output last), so the largest value seen wins.
    pub fn merge(&mut self, other: &Usage) {
        self.input_tokens = self.input_tokens.max(other.input_tokens);
        self.output_tokens = self.output_tokens.max(other.output_tokens);
        self.cached_tokens = self.cached_tokens.max(other.cached_tokens);
    }

    pub fn is_empty(&self) -> bool {
        self.input_tokens == 0 && self.output_tokens == 0 && self.cached_tokens == 0
    }
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Delta {
    pub text: Option<String>,
    pub usage: Option<Usage>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum StreamEvent {
    Delta,
    Usage(Usage),
    Finished,
}

pub struct HttpRequest {
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Value,
}

fn base_url(raw: &str) -> String {
    raw.trim().trim_end_matches('/').to_string()
}

fn percent_encode(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

pub fn build_request(payload: &ChatPayload, api_key: &str) -> Result<HttpRequest, String> {
    if payload.model.trim().is_empty() {
        return Err("Choose a model for this provider first.".into());
    }
    if payload.base_url.trim().is_empty() {
        return Err("Add a base URL for this provider.".into());
    }
    let base = base_url(&payload.base_url);
    Ok(match ProviderKind::parse(&payload.kind) {
        ProviderKind::OpenAi => openai_request(payload, &base, api_key),
        ProviderKind::Anthropic => anthropic_request(payload, &base, api_key),
        ProviderKind::Google => google_request(payload, &base, api_key),
    })
}

/// OpenAI, DeepSeek, OpenRouter and generic compatible endpoints all speak this.
fn openai_request(payload: &ChatPayload, base: &str, api_key: &str) -> HttpRequest {
    let mut messages: Vec<Value> = Vec::new();
    if !payload.system.trim().is_empty() {
        messages.push(json!({ "role": "system", "content": payload.system }));
    }
    for message in &payload.messages {
        messages.push(json!({ "role": message.role, "content": message.content }));
    }

    let mut body = json!({
        "model": payload.model,
        "messages": messages,
        "stream": true,
        "stream_options": { "include_usage": true },
        "max_tokens": payload.max_tokens,
    });
    if let Some(temperature) = payload.temperature {
        body["temperature"] = json!(temperature);
    }

    HttpRequest {
        url: format!("{base}/chat/completions"),
        headers: vec![
            ("Authorization".into(), format!("Bearer {api_key}")),
            ("Content-Type".into(), "application/json".into()),
        ],
        body,
    }
}

fn anthropic_request(payload: &ChatPayload, base: &str, api_key: &str) -> HttpRequest {
    let root = base.strip_suffix("/v1").unwrap_or(base);
    let messages: Vec<Value> = payload
        .messages
        .iter()
        .filter(|message| message.role != "system")
        .map(|message| json!({ "role": message.role, "content": message.content }))
        .collect();

    let mut body = json!({
        "model": payload.model,
        "messages": messages,
        "max_tokens": payload.max_tokens,
        "stream": true,
    });
    if !payload.system.trim().is_empty() {
        body["system"] = json!(payload.system);
    }
    if let Some(temperature) = payload.temperature {
        body["temperature"] = json!(temperature);
    }

    HttpRequest {
        url: format!("{root}/v1/messages"),
        headers: vec![
            ("x-api-key".into(), api_key.to_string()),
            ("anthropic-version".into(), ANTHROPIC_VERSION.into()),
            ("Content-Type".into(), "application/json".into()),
        ],
        body,
    }
}

fn google_request(payload: &ChatPayload, base: &str, api_key: &str) -> HttpRequest {
    let root = if base.contains("/v1beta") {
        base.to_string()
    } else {
        format!("{base}/v1beta")
    };

    let contents: Vec<Value> = payload
        .messages
        .iter()
        .filter(|message| message.role != "system")
        .map(|message| {
            let role = if message.role == "assistant" {
                "model"
            } else {
                "user"
            };
            json!({ "role": role, "parts": [{ "text": message.content }] })
        })
        .collect();

    let mut body = json!({
        "contents": contents,
        "generationConfig": { "maxOutputTokens": payload.max_tokens },
    });
    if let Some(temperature) = payload.temperature {
        body["generationConfig"]["temperature"] = json!(temperature);
    }
    if !payload.system.trim().is_empty() {
        body["systemInstruction"] = json!({ "parts": [{ "text": payload.system }] });
    }

    HttpRequest {
        url: format!(
            "{root}/models/{}:streamGenerateContent?alt=sse&key={}",
            payload.model,
            percent_encode(api_key)
        ),
        headers: vec![("Content-Type".into(), "application/json".into())],
        body,
    }
}

/// Translate one SSE payload into text and/or usage.
pub fn parse_chunk(kind: ProviderKind, data: &str) -> Result<Delta, String> {
    let value: Value = serde_json::from_str(data)
        .map_err(|error| format!("Unexpected response from the provider: {error}"))?;
    Ok(match kind {
        ProviderKind::OpenAi => parse_openai(&value),
        ProviderKind::Anthropic => parse_anthropic(&value),
        ProviderKind::Google => parse_google(&value),
    })
}

fn parse_openai(value: &Value) -> Delta {
    let mut delta = Delta::default();
    if let Some(text) = value["choices"][0]["delta"]["content"].as_str() {
        delta.text = Some(text.to_string());
    }
    if value["usage"].is_object() {
        delta.usage = Some(Usage {
            input_tokens: value["usage"]["prompt_tokens"].as_u64().unwrap_or(0),
            output_tokens: value["usage"]["completion_tokens"].as_u64().unwrap_or(0),
            cached_tokens: value["usage"]["prompt_tokens_details"]["cached_tokens"]
                .as_u64()
                .unwrap_or(0),
        });
    }
    delta
}

fn parse_anthropic(value: &Value) -> Delta {
    let mut delta = Delta::default();
    match value["type"].as_str().unwrap_or_default() {
        "content_block_delta" => {
            if let Some(text) = value["delta"]["text"].as_str() {
                delta.text = Some(text.to_string());
            }
        }
        "message_start" => {
            delta.usage = Some(Usage {
                input_tokens: value["message"]["usage"]["input_tokens"]
                    .as_u64()
                    .unwrap_or(0),
                output_tokens: value["message"]["usage"]["output_tokens"]
                    .as_u64()
                    .unwrap_or(0),
                cached_tokens: value["message"]["usage"]["cache_read_input_tokens"]
                    .as_u64()
                    .unwrap_or(0),
            });
        }
        "message_delta" => {
            delta.usage = Some(Usage {
                input_tokens: value["usage"]["input_tokens"].as_u64().unwrap_or(0),
                output_tokens: value["usage"]["output_tokens"].as_u64().unwrap_or(0),
                cached_tokens: value["usage"]["cache_read_input_tokens"]
                    .as_u64()
                    .unwrap_or(0),
            });
        }
        _ => {}
    }
    delta
}

fn parse_google(value: &Value) -> Delta {
    let mut delta = Delta::default();
    if let Some(parts) = value["candidates"][0]["content"]["parts"].as_array() {
        let text: String = parts
            .iter()
            .filter_map(|part| part["text"].as_str())
            .collect::<Vec<_>>()
            .join("");
        if !text.is_empty() {
            delta.text = Some(text);
        }
    }
    if value["usageMetadata"].is_object() {
        delta.usage = Some(Usage {
            input_tokens: value["usageMetadata"]["promptTokenCount"]
                .as_u64()
                .unwrap_or(0),
            output_tokens: value["usageMetadata"]["candidatesTokenCount"]
                .as_u64()
                .unwrap_or(0),
            cached_tokens: value["usageMetadata"]["cachedContentTokenCount"]
                .as_u64()
                .unwrap_or(0),
        });
    }
    delta
}

/// Read a chunked body to completion, emitting deltas, usage and a final event.
/// Cancellation is checked between chunks so Stop is immediate.
pub async fn consume_stream<S, E>(
    kind: ProviderKind,
    stream: S,
    cancelled: Arc<AtomicBool>,
    emit: &mut (dyn FnMut(StreamEvent, String) + Send),
) -> Result<(), String>
where
    S: futures_util::Stream<Item = Result<bytes::Bytes, E>> + Send,
    E: std::fmt::Display + Send,
{
    let mut stream = Box::pin(stream);
    let mut buffer = SseBuffer::default();
    let mut usage = Usage::default();

    while let Some(item) = stream.next().await {
        if cancelled.load(Ordering::Relaxed) {
            finish(&usage, emit);
            return Ok(());
        }
        let bytes = item.map_err(|error| format!("The response stream broke: {error}"))?;
        let text = String::from_utf8_lossy(&bytes).to_string();

        for data in buffer.push(&text) {
            if data.trim() == "[DONE]" {
                finish(&usage, emit);
                return Ok(());
            }
            let delta = parse_chunk(kind, &data)?;
            if let Some(chunk) = delta.text {
                if !chunk.is_empty() {
                    emit(StreamEvent::Delta, chunk);
                }
            }
            if let Some(next) = delta.usage {
                usage.merge(&next);
            }
        }
    }

    finish(&usage, emit);
    Ok(())
}

fn finish(usage: &Usage, emit: &mut (dyn FnMut(StreamEvent, String) + Send)) {
    if !usage.is_empty() {
        emit(StreamEvent::Usage(*usage), String::new());
    }
    emit(StreamEvent::Finished, String::new());
}

#[cfg(test)]
mod tests {
    use super::*;

    fn payload(kind: &str) -> ChatPayload {
        ChatPayload {
            provider_id: "p1".into(),
            kind: kind.into(),
            base_url: "https://api.example.com/".into(),
            model: "test-model".into(),
            system: "You are terse.".into(),
            messages: vec![
                ChatMessage {
                    role: "user".into(),
                    content: "hello".into(),
                },
                ChatMessage {
                    role: "assistant".into(),
                    content: "hi".into(),
                },
            ],
            max_tokens: 256,
            temperature: None,
        }
    }

    #[test]
    fn openai_request_targets_chat_completions() {
        let request = build_request(&payload("openai"), "sk-test").unwrap();
        assert_eq!(request.url, "https://api.example.com/chat/completions");
        assert_eq!(request.body["messages"][0]["role"], "system");
        assert_eq!(request.body["messages"][1]["content"], "hello");
        assert_eq!(request.body["stream"], true);
        assert_eq!(request.body["max_tokens"], 256);
        assert!(request.body.get("temperature").is_none());
        assert_eq!(request.headers[0].1, "Bearer sk-test");
    }

    #[test]
    fn anthropic_request_uses_messages_api_and_system_field() {
        let request = build_request(&payload("anthropic"), "sk-ant").unwrap();
        assert_eq!(request.url, "https://api.example.com/v1/messages");
        assert_eq!(request.body["system"], "You are terse.");
        assert_eq!(request.body["messages"].as_array().unwrap().len(), 2);
        assert!(request
            .headers
            .iter()
            .any(|(name, value)| name == "x-api-key" && value == "sk-ant"));
        assert!(request
            .headers
            .iter()
            .any(|(name, _)| name == "anthropic-version"));
    }

    #[test]
    fn google_request_streams_sse_with_encoded_key() {
        let request = build_request(&payload("google"), "key with space").unwrap();
        assert!(request.url.contains(":streamGenerateContent?alt=sse"));
        assert!(request.url.contains("key=key%20with%20space"));
        assert_eq!(request.body["contents"][1]["role"], "model");
    }

    #[test]
    fn unknown_kind_falls_back_to_openai_compatible() {
        assert_eq!(ProviderKind::parse("deepseek"), ProviderKind::OpenAi);
        assert_eq!(ProviderKind::parse("openrouter"), ProviderKind::OpenAi);
        assert_eq!(ProviderKind::parse("custom"), ProviderKind::OpenAi);
        assert_eq!(ProviderKind::parse("google"), ProviderKind::Google);
    }

    #[test]
    fn missing_model_is_rejected() {
        let mut request = payload("openai");
        request.model = "  ".into();
        assert!(build_request(&request, "k").is_err());
    }

    #[test]
    fn parses_openai_delta_and_usage() {
        let delta = parse_chunk(
            ProviderKind::OpenAi,
            r#"{"choices":[{"delta":{"content":"Hel"}}]}"#,
        )
        .unwrap();
        assert_eq!(delta.text.as_deref(), Some("Hel"));

        let usage = parse_chunk(
            ProviderKind::OpenAi,
            r#"{"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":34,"prompt_tokens_details":{"cached_tokens":5}}}"#,
        )
        .unwrap()
        .usage
        .unwrap();
        assert_eq!(
            usage,
            Usage {
                input_tokens: 12,
                output_tokens: 34,
                cached_tokens: 5
            }
        );
    }

    #[test]
    fn parses_anthropic_usage_in_two_stages() {
        let start = parse_chunk(
            ProviderKind::Anthropic,
            r#"{"type":"message_start","message":{"usage":{"input_tokens":20}}}"#,
        )
        .unwrap()
        .usage
        .unwrap();
        let end = parse_chunk(
            ProviderKind::Anthropic,
            r#"{"type":"message_delta","usage":{"output_tokens":7}}"#,
        )
        .unwrap()
        .usage
        .unwrap();

        let mut merged = start;
        merged.merge(&end);
        assert_eq!(merged.input_tokens, 20);
        assert_eq!(merged.output_tokens, 7);

        let text = parse_chunk(
            ProviderKind::Anthropic,
            r#"{"type":"content_block_delta","delta":{"text":"ok"}}"#,
        )
        .unwrap();
        assert_eq!(text.text.as_deref(), Some("ok"));
    }

    #[test]
    fn parses_google_parts_and_usage() {
        let delta = parse_chunk(
            ProviderKind::Google,
            r#"{"candidates":[{"content":{"parts":[{"text":"a"},{"text":"b"}]}}],"usageMetadata":{"promptTokenCount":3,"candidatesTokenCount":4}}"#,
        )
        .unwrap();
        assert_eq!(delta.text.as_deref(), Some("ab"));
        assert_eq!(delta.usage.unwrap().output_tokens, 4);
    }

    fn body(
        chunks: Vec<&'static str>,
    ) -> impl futures_util::Stream<Item = Result<bytes::Bytes, String>> {
        futures_util::stream::iter(
            chunks
                .into_iter()
                .map(|chunk| Ok(bytes::Bytes::from(chunk.to_string()))),
        )
    }

    #[tokio::test]
    async fn streams_text_then_usage() {
        let mut text = String::new();
        let mut usage = Usage::default();
        let mut finished = 0;
        cancel::begin("t1");
        let result = consume_stream(
            ProviderKind::OpenAi,
            body(vec![
                "data: {\"choices\":[{\"delta\":{\"content\":\"Hel\"}}]}\n\n",
                "data: {\"choices\":[{\"delta\":{\"content\":\"lo\"}}]}\n\n",
                "data: {\"choices\":[],\"usage\":{\"prompt_tokens\":2,\"completion_tokens\":3}}\n\n",
                "data: [DONE]\n\n",
            ]),
            Arc::new(AtomicBool::new(false)),
            &mut |event, chunk| match event {
                StreamEvent::Delta => text.push_str(&chunk),
                StreamEvent::Usage(value) => usage = value,
                StreamEvent::Finished => finished += 1,
            },
        )
        .await;

        assert!(result.is_ok());
        assert_eq!(text, "Hello");
        assert_eq!(usage.output_tokens, 3);
        assert_eq!(finished, 1);
    }

    #[tokio::test]
    async fn stop_flag_ends_the_stream_early() {
        let token = Arc::new(AtomicBool::new(true));
        let mut finished = 0;
        consume_stream(
            ProviderKind::OpenAi,
            body(vec![
                "data: {\"choices\":[{\"delta\":{\"content\":\"x\"}}]}\n\n",
            ]),
            token,
            &mut |event, _| {
                if event == StreamEvent::Finished {
                    finished += 1;
                }
            },
        )
        .await
        .unwrap();
        assert_eq!(finished, 1);
    }

    #[tokio::test]
    async fn malformed_payload_surfaces_an_error() {
        let result = consume_stream(
            ProviderKind::OpenAi,
            body(vec!["data: not-json\n\n"]),
            Arc::new(AtomicBool::new(false)),
            &mut |_, _| {},
        )
        .await;
        assert!(result.is_err());
    }
}
