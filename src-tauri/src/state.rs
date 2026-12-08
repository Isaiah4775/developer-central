use std::path::PathBuf;
use std::process::{Child, ExitStatus};
use std::sync::Mutex;
use tauri::AppHandle;

/// Process-wide app state for the open project and active terminal process.
#[derive(Default)]
pub struct AppState {
    inner: Mutex<StateInner>,
    pub interactive_terminal: crate::services::terminal::TerminalManager,
}

#[derive(Default)]
struct StateInner {
    root: Option<PathBuf>,
    terminal: Option<Child>,
    remote_mount: Option<crate::services::remote::RemoteMount>,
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

        pub fn set_remote_mount(
            &self,
            mount: crate::services::remote::RemoteMount,
        ) -> Result<PathBuf, String> {
            let root = mount.mountpoint.clone();
            let mut guard = self
                .inner
                .lock()
                .map_err(|_| "Project state is unavailable".to_string())?;
            if let Some(previous) = guard.remote_mount.take() {
                previous.unmount();
            }
            guard.root = Some(root.clone());
            guard.remote_mount = Some(mount);
            Ok(root)
        }

        pub fn disconnect_remote(&self) {
            if let Ok(mut guard) = self.inner.lock() {
                if let Some(mount) = guard.remote_mount.take() {
                    mount.unmount();
                }
                guard.root = None;
            }
        }
    }

    pub fn root(&self) -> Option<PathBuf> {
        self.inner.lock().ok().and_then(|guard| guard.root.clone())
    }

    pub fn require_root(&self) -> Result<PathBuf, String> {
        self.root()
            .ok_or_else(|| "No project is open. Open a folder to get started.".to_string())
    }

    pub fn start_terminal(&self, mut child: Child) -> Result<(), String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Terminal state is unavailable".to_string())?;
        if guard.terminal.is_some() {
            let _ = child.kill();
            let _ = child.wait();
            return Err("A terminal command is already running".into());
        }
        guard.terminal = Some(child);
        Ok(())
    }

    pub fn terminal_try_wait(&self) -> Result<Option<ExitStatus>, String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Terminal state is unavailable".to_string())?;
        guard
            .terminal
            .as_mut()
            .ok_or_else(|| "No terminal command is running".to_string())?
            .try_wait()
            .map_err(|error| format!("Could not inspect terminal process: {error}"))
    }

    pub fn finish_terminal(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            guard.terminal = None;
        }
    }

    pub fn write_terminal_input(&self, input: &[u8]) -> Result<(), String> {
        use std::io::Write;

        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Terminal state is unavailable".to_string())?;
        let child = guard
            .terminal
            .as_mut()
            .ok_or_else(|| "No terminal command is running".to_string())?;
        child
            .stdin
            .as_mut()
            .ok_or_else(|| "Terminal input is unavailable".to_string())?
            .write_all(input)
            .map_err(|error| format!("Could not write terminal input: {error}"))
    }

    pub fn terminate_terminal(&self) -> Result<(), String> {
        let mut guard = self
            .inner
            .lock()
            .map_err(|_| "Terminal state is unavailable".to_string())?;
        let child = guard
            .terminal
            .as_mut()
            .ok_or_else(|| "No terminal command is running".to_string())?;

        #[cfg(unix)]
        unsafe {
            libc::killpg(child.id() as i32, libc::SIGTERM);
        }
        #[cfg(not(unix))]
        child
            .kill()
            .map_err(|error| format!("Could not terminate terminal process: {error}"))?;

        Ok(())
    }

    pub fn start_interactive_terminal(
        &self,
        app: AppHandle,
        shell: &str,
        cols: u16,
        rows: u16,
    ) -> Result<String, String> {
        let root = self
            .root()
            .or_else(|| std::env::var_os("HOME").map(PathBuf::from))
            .or_else(|| std::env::current_dir().ok())
            .unwrap_or_else(|| PathBuf::from("."));
        self.interactive_terminal
            .start(app, root, shell, cols, rows)
    }
}
