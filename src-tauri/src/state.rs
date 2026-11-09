use std::path::PathBuf;
use std::sync::Mutex;

/// Process-wide app state. The project root lives here so the frontend can never
/// widen the sandbox it operates in.
#[derive(Default)]
pub struct AppState {
    inner: Mutex<StateInner>,
}

#[derive(Default)]
struct StateInner {
    root: Option<PathBuf>,
}

impl AppState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_root(&self, root: PathBuf) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.root = Some(root);
        }
    }

    pub fn clear_root(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.root = None;
        }
    }

    pub fn root(&self) -> Option<PathBuf> {
        self.inner.lock().ok().and_then(|guard| guard.root.clone())
    }

    pub fn require_root(&self) -> Result<PathBuf, String> {
        self.root()
            .ok_or_else(|| "No project is open. Open a folder to get started.".to_string())
    }
}
