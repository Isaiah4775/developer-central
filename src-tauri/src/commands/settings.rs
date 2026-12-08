use crate::paths::CmdResult;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// Everything the app persists lives in this file inside the OS app-config dir.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: String,
    pub accent: String,
    /// Ask before deleting files or discarding unsaved changes.
    pub confirm_destructive: bool,
    pub editor: EditorSettings,
    pub terminal: TerminalSettings,
    pub ai: AiSettings,
    pub recent_projects: Vec<String>,
    /// Non-secret integration configuration (tokens live in the keychain).
    #[serde(default)]
    pub integrations: IntegrationsSettings,
    /// Plugin ids the user turned off in Settings → Plugins.
    #[serde(default)]
    pub disabled_plugins: Vec<String>,
    #[serde(default)]
    pub remote_profiles: Vec<crate::commands::remote::RemoteProfile>,
    #[serde(default)]
    pub ghostty_mirror_url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct IntegrationsSettings {
    /// Jira cloud instance, e.g. https://your-domain.atlassian.net
    pub jira_base_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct EditorSettings {
    pub font_size: u32,
    pub tab_size: u32,
    pub word_wrap: bool,
    pub autosave: bool,
    #[serde(default)]
    pub vim_mode: bool,
    #[serde(default = "default_true")]
    pub minimap: bool,
    #[serde(default)]
    pub format_on_save: bool,
    #[serde(default = "default_true")]
    pub show_outline: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TerminalSettings {
    pub font_size: u32,
    pub shell: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiProviderConfig {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub base_url: String,
    pub model: String,
    pub context_window: u32,
    /// USD per million input tokens.
    pub input_price: f64,
    /// USD per million output tokens.
    pub output_price: f64,
    pub enabled: bool,
    /// Sampling temperature sent with each request.
    #[serde(default = "default_temperature")]
    pub temperature: f64,
    /// Completion cap in tokens.
    #[serde(default = "default_max_tokens")]
    pub max_tokens: u32,
}

fn default_temperature() -> f64 {
    0.2
}

fn default_max_tokens() -> u32 {
    2048
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AgentSettings {
    /// Upper bound on model turns in one agent run.
    pub max_steps: u32,
    /// Allow the agent to run commands at all (reads, tests and builds).
    pub allow_commands: bool,
}

impl Default for AgentSettings {
    fn default() -> Self {
        Self {
            max_steps: 12,
            allow_commands: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiSettings {
    pub enabled: bool,
    pub active_provider: String,
    pub system_prompt: String,
    pub providers: Vec<AiProviderConfig>,
    /// Bounds and permissions for the Stage 4 coding agent.
    #[serde(default)]
    pub agent: AgentSettings,
    /// Let the assistant propose file edits the user reviews before applying.
    #[serde(default = "default_true")]
    pub allow_edits: bool,
    /// Stage 1 stored the key inline. It is migrated into the credential store on
    /// first launch and blanked here, so settings.json never holds a secret.
    pub api_key: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: "dark".into(),
            accent: "indigo".into(),
            confirm_destructive: true,
            editor: EditorSettings::default(),
            terminal: TerminalSettings::default(),
            ai: AiSettings::default(),
            recent_projects: Vec::new(),
            integrations: IntegrationsSettings::default(),
            disabled_plugins: Vec::new(),
            remote_profiles: Vec::new(),
            ghostty_mirror_url: String::new(),
        }
    }
}

impl Default for EditorSettings {
    fn default() -> Self {
        Self {
            font_size: 13,
            tab_size: 2,
            word_wrap: false,
            autosave: false,
            vim_mode: false,
            minimap: true,
            format_on_save: false,
            show_outline: true,
        }
    }
}

impl Default for TerminalSettings {
    fn default() -> Self {
        Self {
            font_size: 12,
            shell: "zsh".into(),
        }
    }
}

impl Default for AiProviderConfig {
    fn default() -> Self {
        Self {
            id: "custom".into(),
            kind: "openai".into(),
            label: "Custom".into(),
            base_url: "http://localhost:11434/v1".into(),
            model: "llama3.1".into(),
            context_window: 32_000,
            input_price: 0.0,
            output_price: 0.0,
            enabled: false,
            temperature: default_temperature(),
            max_tokens: default_max_tokens(),
        }
    }
}

/// Catalogue shipped with a fresh install; every field stays user-editable.
fn default_providers() -> Vec<AiProviderConfig> {
    vec![
        AiProviderConfig {
            id: "openai".into(),
            kind: "openai".into(),
            label: "OpenAI".into(),
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-4o-mini".into(),
            context_window: 128_000,
            input_price: 0.15,
            output_price: 0.6,
            enabled: true,
            temperature: 0.2,
            max_tokens: 2048,
        },
        AiProviderConfig {
            id: "anthropic".into(),
            kind: "anthropic".into(),
            label: "Anthropic".into(),
            base_url: "https://api.anthropic.com".into(),
            model: "claude-sonnet-4-5".into(),
            context_window: 200_000,
            input_price: 3.0,
            output_price: 15.0,
            enabled: false,
            temperature: 0.2,
            max_tokens: 2048,
        },
        AiProviderConfig {
            id: "google".into(),
            kind: "google".into(),
            label: "Google".into(),
            base_url: "https://generativelanguage.googleapis.com".into(),
            model: "gemini-2.0-flash".into(),
            context_window: 1_000_000,
            input_price: 0.1,
            output_price: 0.4,
            enabled: false,
            temperature: 0.2,
            max_tokens: 2048,
        },
        AiProviderConfig {
            id: "deepseek".into(),
            kind: "openai".into(),
            label: "DeepSeek".into(),
            base_url: "https://api.deepseek.com/v1".into(),
            model: "deepseek-chat".into(),
            context_window: 64_000,
            input_price: 0.27,
            output_price: 1.1,
            enabled: false,
            temperature: 0.2,
            max_tokens: 2048,
        },
        AiProviderConfig {
            id: "openrouter".into(),
            kind: "openai".into(),
            label: "OpenRouter".into(),
            base_url: "https://openrouter.ai/api/v1".into(),
            model: "openai/gpt-4o-mini".into(),
            context_window: 128_000,
            input_price: 0.15,
            output_price: 0.6,
            enabled: false,
            temperature: 0.2,
            max_tokens: 2048,
        },
        AiProviderConfig {
            id: "custom".into(),
            kind: "openai".into(),
            label: "Custom (OpenAI-compatible)".into(),
            base_url: "http://localhost:11434/v1".into(),
            model: "llama3.1".into(),
            context_window: 32_000,
            input_price: 0.0,
            output_price: 0.0,
            enabled: false,
            temperature: 0.2,
            max_tokens: 2048,
        },
    ]
}

impl Default for AiSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            active_provider: "openai".into(),
            system_prompt: String::new(),
            providers: default_providers(),
            agent: AgentSettings::default(),
            allow_edits: true,
            api_key: String::new(),
        }
    }
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Cannot locate the app config directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create config directory: {e}"))?;
    Ok(dir.join("settings.json"))
}

pub fn load(app: &AppHandle) -> Settings {
    let Ok(path) = settings_path(app) else {
        return Settings::default();
    };
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str(&raw).unwrap_or_default(),
        Err(_) => Settings::default(),
    }
}

fn persist(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    let path = settings_path(app)?;
    let raw = serde_json::to_string_pretty(settings)
        .map_err(|e| format!("Cannot serialise settings: {e}"))?;
    fs::write(&path, raw).map_err(|e| format!("Cannot write settings: {e}"))
}

#[tauri::command]
pub fn settings_load(app: AppHandle) -> Settings {
    load(&app)
}

#[tauri::command]
pub fn settings_save(app: AppHandle, settings: Settings) -> CmdResult<Settings> {
    let mut next = settings;
    // The recent list is owned by the backend; never lose it on a UI save.
    if next.recent_projects.is_empty() {
        next.recent_projects = load(&app).recent_projects;
    }
    next.recent_projects.truncate(8);
    persist(&app, &next)?;
    Ok(next)
}

/// Record a project in the recent list (most recent first, max 8).
pub fn remember_project(app: &AppHandle, root: &Path) {
    let mut settings = load(app);
    let path = root.to_string_lossy().to_string();
    settings
        .recent_projects
        .retain(|existing| existing != &path);
    settings.recent_projects.insert(0, path);
    settings.recent_projects.truncate(8);
    let _ = persist(app, &settings);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_settings_ship_every_supported_provider() {
        let settings = Settings::default();
        let ids: Vec<&str> = settings
            .ai
            .providers
            .iter()
            .map(|p| p.id.as_str())
            .collect();
        for expected in [
            "openai",
            "anthropic",
            "google",
            "deepseek",
            "openrouter",
            "custom",
        ] {
            assert!(ids.contains(&expected), "missing {expected}");
        }
        assert_eq!(settings.ai.active_provider, "openai");
    }

    #[test]
    fn provider_config_survives_a_serde_round_trip() {
        let settings = Settings::default();
        let raw = serde_json::to_string(&settings).unwrap();
        let parsed: Settings = serde_json::from_str(&raw).unwrap();
        assert_eq!(parsed.ai.providers.len(), settings.ai.providers.len());
        assert_eq!(parsed.ai.providers[1].input_price, 3.0);
    }

    #[test]
    fn sampling_and_edit_defaults_are_sane() {
        let settings = Settings::default();
        for provider in &settings.ai.providers {
            assert!((0.0..=2.0).contains(&provider.temperature));
            assert!(provider.max_tokens >= 64);
        }
        assert!(settings.ai.allow_edits);
    }

    #[test]
    fn older_settings_without_agent_fields_still_load() {
        let raw = r#"{"ai":{"enabled":true,"activeProvider":"openai"}}"#;
        let parsed: Settings = serde_json::from_str(raw).unwrap();
        assert_eq!(parsed.ai.agent.max_steps, 12);
        assert!(parsed.ai.agent.allow_commands);
    }

    #[test]
    fn older_settings_gain_sampling_and_edit_defaults() {
        let raw = r#"{"ai":{"enabled":true,"providers":[{"id":"openai","kind":"openai","label":"OpenAI","baseUrl":"https://api.openai.com/v1","model":"gpt-4o-mini","contextWindow":128000,"inputPrice":0.15,"outputPrice":0.6,"enabled":true}]}}"#;
        let parsed: Settings = serde_json::from_str(raw).unwrap();
        let provider = &parsed.ai.providers[0];
        assert_eq!(provider.temperature, 0.2);
        assert_eq!(provider.max_tokens, 2048);
        assert!(parsed.ai.allow_edits);
    }

    #[test]
    fn stage_one_settings_still_load_and_expose_their_legacy_key() {
        let raw = r#"{"theme":"dark","accent":"rose","ai":{"enabled":true,"provider":"openai","model":"x","baseUrl":"https://x","apiKey":"sk-legacy","routing":"direct"}}"#;
        let parsed: Settings = serde_json::from_str(raw).unwrap();
        assert!(parsed.ai.providers.len() >= 6);
        assert_eq!(parsed.ai.api_key, "sk-legacy");
        assert!(parsed.ai.enabled);
    }
}

#[tauri::command]
pub fn recent_projects(app: AppHandle) -> Vec<String> {
    load(&app)
        .recent_projects
        .into_iter()
        .filter(|path| Path::new(path).is_dir())
        .collect()
}
