//! Plugin commands: list manifests from the plugins dir and toggle enabled.

use crate::paths::CmdResult;
use crate::services::plugins;
use tauri::AppHandle;

#[tauri::command]
pub fn plugins_list(app: AppHandle) -> plugins::PluginList {
    let disabled = crate::commands::settings::load(&app).disabled_plugins;
    plugins::list(&app, &disabled)
}

#[tauri::command]
pub fn plugin_set_enabled(app: AppHandle, id: String, enabled: bool) -> CmdResult<()> {
    let id = id.trim().to_string();
    if id.is_empty()
        || id.len() > 48
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err("Unknown plugin id.".into());
    }
    let mut settings = crate::commands::settings::load(&app);
    settings.disabled_plugins.retain(|existing| existing != &id);
    if !enabled {
        settings.disabled_plugins.push(id);
    }
    crate::commands::settings::settings_save(app, settings)?;
    Ok(())
}
