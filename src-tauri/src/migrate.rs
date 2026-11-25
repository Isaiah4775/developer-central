//! One-time migration from the previous bundle identifier.
//!
//! Renaming the app changed `com.devcommand.center` to `com.developercentral`,
//! which moves three stores: the support directory (settings, window geometry,
//! the secrets fallback and plugins), WebKit's per-app data (localStorage:
//! open tabs, theme, layout, AI conversations) and the keychain items under the
//! old service name. This runs before the webview exists, because the webview
//! opens its data directory as soon as it is created.
//!
//! Every step is additive: nothing is overwritten and nothing is deleted until
//! the copy has been read back. A marker file stops the whole thing from
//! running twice.

#[cfg(any(target_os = "macos", test))]
use std::fs;
#[cfg(any(target_os = "macos", test))]
use std::path::{Path, PathBuf};

#[cfg(target_os = "macos")]
const OLD_ID: &str = "com.devcommand.center";
#[cfg(target_os = "macos")]
const NEW_ID: &str = "com.developercentral";
#[cfg(target_os = "macos")]
const OLD_KEYCHAIN: &str = "com.devcommand.center.ai";
#[cfg(target_os = "macos")]
const NEW_KEYCHAIN: &str = "com.developercentral.ai";
#[cfg(target_os = "macos")]
const MARKER: &str = ".migrated-from-developer-central";
#[cfg(target_os = "macos")]
const LEGACY_MARKER: &str = ".migrated-from-dev-command-center";

/// Integration tokens are stored under these ids; AI provider ids are read
/// from the migrated settings file.
#[cfg(any(target_os = "macos", test))]
const INTEGRATION_IDS: [&str; 5] = ["figma", "linear", "jira", "notion", "slack"];

#[derive(Debug, Default)]
#[cfg(target_os = "macos")]
pub struct Report {
    pub copied: Vec<PathBuf>,
    pub keychain_moved: Vec<String>,
    pub skipped: bool,
    pub errors: Vec<String>,
}

pub fn run() {
    #[cfg(target_os = "macos")]
    {
        let report = macos::migrate();
        if report.skipped {
            return;
        }
        if !report.copied.is_empty() || !report.keychain_moved.is_empty() {
            eprintln!(
                "Migrated from {OLD_ID}: {} item(s) copied, {} credential(s) moved.",
                report.copied.len(),
                report.keychain_moved.len()
            );
        }
        for error in &report.errors {
            eprintln!("Migration: {error}");
        }
    }
}

/// Provider ids recorded in a settings file, so keychain items can be found
/// without guessing (a user may have renamed or added providers).
#[cfg(any(target_os = "macos", test))]
pub fn provider_ids(settings_json: &str) -> Vec<String> {
    let Ok(value) = serde_json::from_str::<serde_json::Value>(settings_json) else {
        return Vec::new();
    };
    value
        .get("ai")
        .and_then(|ai| ai.get("providers"))
        .and_then(|providers| providers.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|provider| provider.get("id").and_then(|id| id.as_str()))
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// Accounts whose keychain items may need moving: every provider plus the
/// fixed integration ids, without duplicates.
#[cfg(any(target_os = "macos", test))]
pub fn secret_accounts(providers: &[String]) -> Vec<String> {
    let mut accounts: Vec<String> = providers.to_vec();
    for id in INTEGRATION_IDS {
        if !accounts.iter().any(|existing| existing == id) {
            accounts.push(id.to_string());
        }
    }
    accounts.retain(|id| {
        !id.is_empty()
            && id.len() <= 64
            && id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    });
    accounts
}

/// Copy a file tree without ever replacing an existing file.
/// Returns the paths that were created.
#[cfg(any(target_os = "macos", test))]
pub fn copy_tree(from: &Path, to: &Path) -> Result<Vec<PathBuf>, String> {
    let mut created = Vec::new();
    if from.is_dir() {
        fs::create_dir_all(to).map_err(|e| format!("Cannot create {}: {e}", to.display()))?;
        let entries =
            fs::read_dir(from).map_err(|e| format!("Cannot read {}: {e}", from.display()))?;
        for entry in entries.flatten() {
            let source = entry.path();
            let target = to.join(entry.file_name());
            if target.exists() {
                continue;
            }
            if source.is_dir() {
                created.extend(copy_tree(&source, &target)?);
            } else {
                fs::copy(&source, &target)
                    .map_err(|e| format!("Cannot copy {}: {e}", source.display()))?;
                created.push(target);
            }
        }
    } else if from.is_file() && !to.exists() {
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Cannot create {}: {e}", parent.display()))?;
        }
        fs::copy(from, to).map_err(|e| format!("Cannot copy {}: {e}", from.display()))?;
        created.push(to.to_path_buf());
    }
    Ok(created)
}

#[cfg(target_os = "macos")]
mod macos {
    use super::*;
    use std::process::Command;

    fn home() -> Option<PathBuf> {
        std::env::var_os("HOME").map(PathBuf::from)
    }

    fn support_dir(id: &str) -> Option<PathBuf> {
        home().map(|home| home.join("Library/Application Support").join(id))
    }

    fn webkit_dir(id: &str) -> Option<PathBuf> {
        home().map(|home| home.join("Library/WebKit").join(id))
    }

    fn keychain_get(service: &str, account: &str) -> Option<String> {
        let out = Command::new("security")
            .args(["find-generic-password", "-a", account, "-s", service, "-w"])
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

    fn keychain_set(service: &str, account: &str, secret: &str) -> bool {
        Command::new("security")
            .args([
                "add-generic-password",
                "-U",
                "-a",
                account,
                "-s",
                service,
                "-w",
                secret,
            ])
            .output()
            .map(|out| out.status.success())
            .unwrap_or(false)
    }

    fn keychain_delete(service: &str, account: &str) {
        let _ = Command::new("security")
            .args(["delete-generic-password", "-a", account, "-s", service])
            .output();
    }

    pub fn migrate() -> Report {
        let mut report = Report::default();
        let (Some(old_dir), Some(new_dir)) = (support_dir(OLD_ID), support_dir(NEW_ID)) else {
            report.skipped = true;
            return report;
        };
        if new_dir.join(MARKER).exists() || new_dir.join(LEGACY_MARKER).exists() {
            report.skipped = true;
            return report;
        }
        if !old_dir.is_dir() {
            // Nothing to migrate: a fresh install under the new identifier.
            report.skipped = true;
            return report;
        }

        // 1. Support directory: settings.json, window.json, secrets.json, plugins.
        match copy_tree(&old_dir, &new_dir) {
            Ok(created) => report.copied.extend(created),
            Err(error) => report.errors.push(error),
        }

        // 2. WebKit data: localStorage holds open tabs, theme, layout and the
        //    AI conversations. Only copied when the new app has not written any.
        if let (Some(old_webkit), Some(new_webkit)) = (webkit_dir(OLD_ID), webkit_dir(NEW_ID)) {
            if !new_webkit.exists() {
                if let Err(error) = copy_tree(&old_webkit, &new_webkit) {
                    report.errors.push(error);
                }
            }
        }

        // 3. Keychain: move each item to the new service, verified before the
        //    old copy is removed, so a failure never loses a token.
        let settings = fs::read_to_string(new_dir.join("settings.json")).unwrap_or_default();
        for account in secret_accounts(&provider_ids(&settings)) {
            let Some(secret) = keychain_get(OLD_KEYCHAIN, &account) else {
                continue;
            };
            if !keychain_set(NEW_KEYCHAIN, &account, &secret) {
                report
                    .errors
                    .push(format!("Could not move the {account} credential."));
                continue;
            }
            if keychain_get(NEW_KEYCHAIN, &account).is_some() {
                keychain_delete(OLD_KEYCHAIN, &account);
                report.keychain_moved.push(account);
            } else {
                report
                    .errors
                    .push(format!("The {account} credential could not be read back."));
            }
        }

        let marker = format!("Migrated from {OLD_ID}.\n");
        if let Err(error) = fs::write(new_dir.join(MARKER), marker) {
            report
                .errors
                .push(format!("Cannot write the migration marker: {error}"));
        }
        report
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dc-migrate-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn reads_provider_ids_and_appends_integrations() {
        let settings = r#"{"ai":{"providers":[{"id":"openai"},{"id":"my-custom"}]}}"#;
        let accounts = secret_accounts(&provider_ids(settings));
        assert!(accounts.contains(&"openai".to_string()));
        assert!(accounts.contains(&"my-custom".to_string()));
        for id in INTEGRATION_IDS {
            assert!(accounts.contains(&id.to_string()));
        }
        assert_eq!(accounts.len(), 7);
    }

    #[test]
    fn rejects_ids_that_could_escape_a_keychain_key() {
        let accounts = secret_accounts(&["a b".into(), "../evil".into(), "ok".into()]);
        assert!(!accounts.contains(&"a b".to_string()));
        assert!(!accounts.contains(&"../evil".to_string()));
        assert!(accounts.contains(&"ok".to_string()));
    }

    #[test]
    fn copies_nested_files_without_overwriting() {
        let root = temp_dir("copy");
        let from = root.join("old");
        let to = root.join("new");
        fs::create_dir_all(from.join("plugins")).unwrap();
        fs::write(from.join("settings.json"), "{\"theme\":\"dark\"}").unwrap();
        fs::write(from.join("plugins/one.json"), "{}").unwrap();

        let created = copy_tree(&from, &to).unwrap();
        assert_eq!(created.len(), 2);
        assert!(to.join("plugins/one.json").is_file());

        // A second run must not clobber an existing file.
        fs::write(to.join("settings.json"), "{\"theme\":\"light\"}").unwrap();
        let again = copy_tree(&from, &to).unwrap();
        assert!(again.is_empty());
        assert_eq!(
            fs::read_to_string(to.join("settings.json")).unwrap(),
            "{\"theme\":\"light\"}"
        );
        let _ = fs::remove_dir_all(&root);
    }
}
