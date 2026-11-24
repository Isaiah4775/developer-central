//! Local plugins: JSON manifests dropped into the app config `plugins/` dir.
//!
//! A manifest declares commands that insert text into the active editor. No
//! code runs from a manifest, so a plugin cannot execute anything — it can
//! only add palette entries. Manifests are validated strictly (ids, titles
//! and insert text are bounded) and listed with an enabled flag the user
//! controls in Settings.

use crate::paths::CmdResult;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const MAX_PLUGINS: usize = 24;
const MAX_COMMANDS: usize = 32;
const MAX_INSERT_LEN: usize = 8_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginCommand {
    pub id: String,
    pub title: String,
    pub insert: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Plugin {
    pub id: String,
    pub name: String,
    pub version: String,
    pub description: String,
    pub enabled: bool,
    pub commands: Vec<PluginCommand>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginList {
    pub dir: String,
    pub plugins: Vec<Plugin>,
}

#[derive(Debug, Deserialize)]
struct Manifest {
    id: String,
    name: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    description: String,
    commands: Vec<RawCommand>,
}

#[derive(Debug, Deserialize)]
struct RawCommand {
    id: String,
    title: String,
    insert: String,
}

pub fn plugins_dir(app: &AppHandle) -> CmdResult<PathBuf> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Cannot locate the app config directory: {e}"))?;
    let dir = dir.join("plugins");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create plugins directory: {e}"))?;
    Ok(dir)
}

fn clean_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 48
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn validate(manifest: &Manifest) -> Result<(), String> {
    if !clean_id(&manifest.id) {
        return Err(format!(
            "Plugin id {:?} must be 1–48 letters, digits, - or _.",
            manifest.id
        ));
    }
    if manifest.name.trim().is_empty() || manifest.name.len() > 80 {
        return Err(format!(
            "Plugin {:?} needs a name of up to 80 characters.",
            manifest.id
        ));
    }
    if manifest.commands.is_empty() || manifest.commands.len() > MAX_COMMANDS {
        return Err(format!(
            "Plugin {:?} must declare 1–{MAX_COMMANDS} commands.",
            manifest.id
        ));
    }
    for command in &manifest.commands {
        if !clean_id(&command.id) {
            return Err(format!(
                "Plugin {:?} has a command with an invalid id.",
                manifest.id
            ));
        }
        if command.title.trim().is_empty() || command.title.len() > 80 {
            return Err(format!(
                "Plugin {:?} has a command title that is empty or too long.",
                manifest.id
            ));
        }
        if command.insert.is_empty() || command.insert.len() > MAX_INSERT_LEN {
            return Err(format!(
                "Plugin {:?} command {:?} must insert 1–{MAX_INSERT_LEN} characters.",
                manifest.id, command.id
            ));
        }
    }
    Ok(())
}

fn load_one(path: &Path, disabled: &[String]) -> Result<Plugin, String> {
    let raw =
        fs::read_to_string(path).map_err(|e| format!("Cannot read {}: {e}", path.display()))?;
    let manifest: Manifest = serde_json::from_str(&raw)
        .map_err(|e| format!("{} is not a valid plugin manifest: {e}", path.display()))?;
    validate(&manifest)?;
    Ok(Plugin {
        enabled: !disabled.iter().any(|id| id == &manifest.id),
        id: manifest.id.clone(),
        name: manifest.name.clone(),
        version: manifest.version.clone(),
        description: manifest.description.clone(),
        commands: manifest
            .commands
            .iter()
            .map(|command| PluginCommand {
                id: command.id.clone(),
                title: command.title.clone(),
                insert: command.insert.clone(),
            })
            .collect(),
    })
}

pub fn list(app: &AppHandle, disabled: &[String]) -> PluginList {
    let dir = match plugins_dir(app) {
        Ok(dir) => dir,
        Err(_) => {
            return PluginList {
                dir: String::new(),
                plugins: Vec::new(),
            }
        }
    };
    let mut plugins = Vec::new();
    let mut seen = std::collections::HashSet::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        let mut paths: Vec<PathBuf> = entries
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| path.extension().and_then(|ext| ext.to_str()) == Some("json"))
            .collect();
        paths.sort();
        for path in paths.iter().take(MAX_PLUGINS) {
            match load_one(path, disabled) {
                Ok(plugin) => {
                    if seen.insert(plugin.id.clone()) {
                        plugins.push(plugin);
                    }
                }
                Err(_) => {
                    // Invalid manifests are skipped, never executed. The UI
                    // only shows working plugins; fixing a file is a local edit.
                }
            }
        }
    }
    plugins.sort_by(|a, b| a.name.cmp(&b.name));
    PluginList {
        dir: dir.to_string_lossy().to_string(),
        plugins,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(id: &str) -> Manifest {
        Manifest {
            id: id.into(),
            name: "Test".into(),
            version: "1.0".into(),
            description: String::new(),
            commands: vec![RawCommand {
                id: "insert".into(),
                title: "Insert".into(),
                insert: "hello".into(),
            }],
        }
    }

    #[test]
    fn accepts_a_minimal_manifest() {
        assert!(validate(&manifest("my-plugin")).is_ok());
    }

    #[test]
    fn rejects_bad_ids_and_empty_commands() {
        assert!(validate(&manifest("../evil")).is_err());
        assert!(validate(&manifest("")).is_err());
        let mut empty = manifest("ok");
        empty.commands.clear();
        assert!(validate(&empty).is_err());
    }

    #[test]
    fn rejects_oversized_insert_text() {
        let mut big = manifest("ok");
        big.commands[0].insert = "x".repeat(MAX_INSERT_LEN + 1);
        assert!(validate(&big).is_err());
    }
}
