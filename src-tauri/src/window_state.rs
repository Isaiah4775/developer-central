//! Window geometry persistence.
//!
//! Geometry lives in its own file so a settings save from the UI can never clobber
//! it, and a saved origin is validated against the current monitor layout so the
//! window never restores off-screen after a display change.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};

/// How much of the window must sit inside a monitor for its position to be kept.
const MIN_VISIBLE: i32 = 120;
const MIN_WIDTH: u32 = 960;
const MIN_HEIGHT: u32 = 620;
const DEFAULT_OFFSET: i32 = 80;

#[derive(Debug, Clone, Copy, Deserialize, Serialize)]
pub struct WindowGeometry {
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
}

#[derive(Debug, Clone, Copy)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

fn state_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Cannot locate the app config directory: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create config directory: {e}"))?;
    Ok(dir.join("window.json"))
}

fn overlap(start_a: i32, len_a: u32, start_b: i32, len_b: u32) -> i32 {
    let end_a = start_a.saturating_add(len_a as i32);
    let end_b = start_b.saturating_add(len_b as i32);
    (end_a.min(end_b) - start_a.max(start_b)).max(0)
}

/// Keep a saved origin when it is still visible, otherwise re-home the window.
pub fn resolve_origin(geometry: WindowGeometry, monitors: &[Rect]) -> (i32, i32) {
    if monitors.is_empty() {
        return (geometry.x, geometry.y);
    }

    let visible = monitors.iter().any(|monitor| {
        overlap(geometry.x, geometry.width, monitor.x, monitor.width) >= MIN_VISIBLE
            && overlap(geometry.y, geometry.height, monitor.y, monitor.height) >= MIN_VISIBLE
    });

    if visible {
        return (geometry.x, geometry.y);
    }

    let first = monitors[0];
    (first.x + DEFAULT_OFFSET, first.y + DEFAULT_OFFSET)
}

pub fn save<R: Runtime>(window: &WebviewWindow<R>) {
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };

    let geometry = WindowGeometry {
        width: size.width,
        height: size.height,
        x: position.x,
        y: position.y,
    };

    let Ok(path) = state_path(window.app_handle()) else {
        return;
    };
    if let Ok(raw) = serde_json::to_string_pretty(&geometry) {
        let _ = fs::write(path, raw);
    }
}

pub fn restore<R: Runtime>(window: &WebviewWindow<R>) {
    let Ok(path) = state_path(window.app_handle()) else {
        return;
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return;
    };
    let Ok(saved) = serde_json::from_str::<WindowGeometry>(&raw) else {
        return;
    };

    let monitors: Vec<Rect> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|monitor| {
            let position = monitor.position();
            let size = monitor.size();
            Rect {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect();

    let (x, y) = resolve_origin(saved, &monitors);
    let _ = window.set_size(PhysicalSize::new(
        saved.width.max(MIN_WIDTH),
        saved.height.max(MIN_HEIGHT),
    ));
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: i32, y: i32, width: u32, height: u32) -> Rect {
        Rect {
            x,
            y,
            width,
            height,
        }
    }

    #[test]
    fn keeps_geometry_that_is_visible() {
        let monitors = [rect(0, 0, 1920, 1080)];
        let geometry = WindowGeometry {
            width: 1440,
            height: 900,
            x: 200,
            y: 120,
        };
        assert_eq!(resolve_origin(geometry, &monitors), (200, 120));
    }

    #[test]
    fn rehomes_offscreen_geometry() {
        let monitors = [rect(0, 0, 1920, 1080)];
        let geometry = WindowGeometry {
            width: 1440,
            height: 900,
            x: 5000,
            y: -3000,
        };
        assert_eq!(resolve_origin(geometry, &monitors), (80, 80));
    }

    #[test]
    fn accepts_a_second_monitor() {
        let monitors = [rect(0, 0, 1920, 1080), rect(1920, 0, 1920, 1080)];
        let geometry = WindowGeometry {
            width: 1200,
            height: 800,
            x: 2200,
            y: 100,
        };
        assert_eq!(resolve_origin(geometry, &monitors), (2200, 100));
    }

    #[test]
    fn keeps_geometry_without_monitor_information() {
        let geometry = WindowGeometry {
            width: 1440,
            height: 900,
            x: -80,
            y: -40,
        };
        assert_eq!(resolve_origin(geometry, &[]), (-80, -40));
    }
}
