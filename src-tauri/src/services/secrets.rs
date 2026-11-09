//! Credential storage for AI provider keys.
//!
//! Keys go to the OS keychain when it is available and fall back to a `0600`
//! file inside the app config directory. They never live in `settings.json`, so
//! changing a provider's model or copying settings cannot leak a key, and the
//! frontend never receives one back — it only asks whether one exists.

use crate::paths::CmdResult;
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
#[cfg(unix)]
use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
use tauri::{AppHandle, Manager};

const SERVICE: &str = "com.devcommand.center.ai";
const MAX_KEY_LEN: usize = 4096;

fn sanitize(provider_id: &str) -> CmdResult<String> {
    let id = provider_id.trim();
    if id.is_empty() {
        return Err("Provider id is required".into());
    }
    if id.len() > 64 {
        return Err("Provider id is too long".into());
    }
    if !id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Provider id may only contain letters, digits, - and _".into());
    }
    Ok(id.to_string())
}

fn store_file(app: &AppHandle) -> CmdResult<PathBuf> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Cannot locate the app config directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create config directory: {e}"))?;
    Ok(dir.join("secrets.json"))
}

fn read_file_map(app: &AppHandle) -> BTreeMap<String, String> {
    let Ok(path) = store_file(app) else {
        return BTreeMap::new();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return BTreeMap::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

fn write_file_map(app: &AppHandle, map: &BTreeMap<String, String>) -> CmdResult<()> {
    let path = store_file(app)?;
    let raw = serde_json::to_string_pretty(map)
        .map_err(|e| format!("Cannot serialise credentials: {e}"))?;

    #[cfg(unix)]
    {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&path)
            .map_err(|e| format!("Cannot write credentials: {e}"))?;
        file.write_all(raw.as_bytes())
            .map_err(|e| format!("Cannot write credentials: {e}"))?;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    #[cfg(not(unix))]
    {
        fs::write(&path, raw).map_err(|e| format!("Cannot write credentials: {e}"))?;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn keychain_set(account: &str, secret: &str) -> bool {
    std::process::Command::new("security")
        .args([
            "add-generic-password",
            "-U",
            "-a",
            account,
            "-s",
            SERVICE,
            "-w",
            secret,
        ])
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false)
}

#[cfg(target_os = "macos")]
fn keychain_get(account: &str) -> Option<String> {
    let out = std::process::Command::new("security")
        .args([
            "find-generic-password",
            "-a",
            account,
            "-s",
            SERVICE,
            "-w",
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let value = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if value.is_empty() {
        None
    } else {
        Some(value)
    }
}

#[cfg(target_os = "macos")]
fn keychain_delete(account: &str) {
    let _ = std::process::Command::new("security")
        .args(["delete-generic-password", "-a", account, "-s", SERVICE])
        .output();
}

pub fn set(app: &AppHandle, provider_id: &str, key: &str) -> CmdResult<()> {
    let id = sanitize(provider_id)?;
    let key = key.trim().to_string();
    if key.is_empty() {
        return clear(app, &id);
    }
    if key.len() > MAX_KEY_LEN {
        return Err("That API key is too long to store".into());
    }

    #[cfg(target_os = "macos")]
    if keychain_set(&id, &key) {
        // Remove any stale fallback copy so one source of truth remains.
        let mut map = read_file_map(app);
        if map.remove(&id).is_some() {
            let _ = write_file_map(app, &map);
        }
        return Ok(());
    }

    let mut map = read_file_map(app);
    map.insert(id, key);
    write_file_map(app, &map)
}

pub fn get(app: &AppHandle, provider_id: &str) -> Option<String> {
    let id = sanitize(provider_id).ok()?;

    #[cfg(target_os = "macos")]
    if let Some(secret) = keychain_get(&id) {
        return Some(secret);
    }

    read_file_map(app).get(&id).cloned()
}

pub fn clear(app: &AppHandle, provider_id: &str) -> CmdResult<()> {
    let id = sanitize(provider_id)?;

    #[cfg(target_os = "macos")]
    keychain_delete(&id);

    let mut map = read_file_map(app);
    if map.remove(&id).is_some() {
        write_file_map(app, &map)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_plain_provider_ids() {
        assert_eq!(sanitize("openai").unwrap(), "openai");
        assert_eq!(sanitize("my_custom-1").unwrap(), "my_custom-1");
    }

    #[test]
    fn rejects_ids_that_could_escape_a_keychain_key() {
        assert!(sanitize("").is_err());
        assert!(sanitize("a b").is_err());
        assert!(sanitize("../evil").is_err());
        assert!(sanitize("a;rm -rf /").is_err());
        assert!(sanitize(&"x".repeat(65)).is_err());
    }
}
