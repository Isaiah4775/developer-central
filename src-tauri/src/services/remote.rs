use crate::paths::CmdResult;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug)]
pub struct RemoteMount {
    pub mountpoint: PathBuf,
    process: Child,
}

impl RemoteMount {
    pub fn mount(host: &str, user: &str, port: u16, remote_path: &str) -> CmdResult<Self> {
        let host = host.trim();
        let user = user.trim();
        let remote_path = remote_path.trim();
        if host.is_empty() || remote_path.is_empty() {
            return Err("Remote host and path are required".into());
        }
        if remote_path.contains('\n') || host.contains('\n') || user.contains('\n') {
            return Err("Remote connection fields cannot contain newlines".into());
        }

        let root = std::env::temp_dir().join(format!(
            "developer-central-remote-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map_err(|_| "Could not create a remote mount id")?
                .as_nanos()
        ));
        fs::create_dir_all(&root)
            .map_err(|error| format!("Could not create mount directory: {error}"))?;

        let target = if user.is_empty() {
            host.to_string()
        } else {
            format!("{user}@{host}")
        };
        let mut command = Command::new("sshfs");
        command
            .arg(format!("{target}:{remote_path}"))
            .arg(&root)
            .arg("-p")
            .arg(port.to_string())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());

        let process = command.spawn().map_err(|error| {
            let _ = fs::remove_dir(&root);
            format!("Could not start sshfs. Install sshfs and ensure it is on PATH: {error}")
        })?;

        std::thread::sleep(std::time::Duration::from_millis(350));
        if !is_mounted(&root) {
            let output = process
                .stderr
                .as_ref()
                .and_then(|stderr| stderr.try_clone().ok())
                .and_then(|mut stderr| {
                    use std::io::Read;
                    let mut text = String::new();
                    stderr.read_to_string(&mut text).ok().map(|_| text)
                })
                .unwrap_or_default();
            let mut process = process;
            let _ = process.kill();
            let _ = process.wait();
            let _ = fs::remove_dir(&root);
            return Err(if output.trim().is_empty() {
                "sshfs could not mount the remote project".into()
            } else {
                format!(
                    "sshfs could not mount the remote project: {}",
                    output.trim()
                )
            });
        }

        Ok(Self {
            mountpoint: root,
            process,
        })
    }

    pub fn unmount(mut self) {
        let _ = unmount(&self.mountpoint);
        let _ = self.process.kill();
        let _ = self.process.wait();
        let _ = fs::remove_dir(&self.mountpoint);
    }
}

impl Drop for RemoteMount {
    fn drop(&mut self) {
        let _ = unmount(&self.mountpoint);
        let _ = self.process.kill();
    }
}

fn is_mounted(path: &Path) -> bool {
    #[cfg(target_os = "linux")]
    {
        Command::new("mountpoint")
            .arg("-q")
            .arg(path)
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "linux"))]
    {
        path.read_dir().is_ok()
    }
}

fn unmount(path: &Path) -> std::io::Result<()> {
    #[cfg(target_os = "macos")]
    {
        Command::new("umount").arg(path).status()?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("fusermount3").arg("-u").arg(path).status()?;
    }
    #[cfg(target_os = "windows")]
    {
        let _ = path;
    }
    Ok(())
}
