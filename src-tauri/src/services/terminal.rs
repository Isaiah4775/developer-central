use ghostty_vt::{
    render::{CellIterator, RowIterator},
    screen::CellWide,
    style::Underline,
    RenderState, Terminal, TerminalOptions,
};
use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::{
    io::{Read, Write},
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc::{self, Receiver, RecvTimeoutError, Sender, SyncSender},
        Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

static NEXT_SESSION: AtomicU64 = AtomicU64::new(1);

const SCROLLBACK_BYTES: usize = 8 * 1024 * 1024;
const OUTPUT_FRAME_INTERVAL: Duration = Duration::from_millis(24);

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalFrame {
    pub session_id: String,
    pub rows: Vec<TerminalRow>,
    pub cursor_x: u16,
    pub cursor_y: u16,
    pub cursor_visible: bool,
    pub foreground: String,
    pub background: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct TerminalRow {
    pub cells: Vec<TerminalCell>,
}

#[derive(Clone, Debug, Serialize)]
pub struct TerminalCell {
    pub x: u16,
    pub width: u8,
    pub text: String,
    pub foreground: String,
    pub background: String,
    pub bold: bool,
    pub faint: bool,
    pub italic: bool,
    pub underline: bool,
    pub strikethrough: bool,
    pub invisible: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TerminalExit {
    pub session_id: String,
    pub code: Option<u32>,
}

enum TerminalMessage {
    Input(Vec<u8>),
    Resize { cols: u16, rows: u16 },
    Scroll(i32),
    Clear,
    Snapshot,
    Ping(SyncSender<()>),
    Shutdown,
    PtyOutput(Vec<u8>),
    PtyClosed(Option<String>),
}

struct SessionHandle {
    id: String,
    root: PathBuf,
    shell: String,
    sender: Sender<TerminalMessage>,
}

struct SessionConfig {
    app: AppHandle,
    id: String,
    root: PathBuf,
    shell: String,
    cols: u16,
    rows: u16,
}

#[derive(Default)]
pub struct TerminalManager {
    current: Mutex<Option<SessionHandle>>,
}

impl TerminalManager {
    pub fn start(
        &self,
        app: AppHandle,
        root: PathBuf,
        shell: &str,
        cols: u16,
        rows: u16,
    ) -> Result<String, String> {
        let mut current = self
            .current
            .lock()
            .map_err(|_| "Terminal state is unavailable".to_string())?;
        let shell = shell.trim().to_string();

        if let Some(session) = current.as_ref() {
            if session.root == root && session.shell == shell && session_is_alive(session) {
                session
                    .sender
                    .send(TerminalMessage::Snapshot)
                    .map_err(|error| format!("Could not refresh terminal: {error}"))?;
                return Ok(session.id.clone());
            }
            let _ = session.sender.send(TerminalMessage::Shutdown);
        }
        *current = None;

        let id = format!(
            "{}-{}",
            std::process::id(),
            NEXT_SESSION.fetch_add(1, Ordering::Relaxed)
        );
        let (sender, receiver) = mpsc::channel();
        let (ready_tx, ready_rx) = mpsc::sync_channel(1);
        let worker_id = id.clone();
        let worker_config = SessionConfig {
            app,
            id: worker_id.clone(),
            root: root.clone(),
            shell: shell.clone(),
            cols: cols.clamp(2, 400),
            rows: rows.clamp(2, 200),
        };
        let worker_sender = sender.clone();
        let startup_error_tx = ready_tx.clone();
        let failure_app = worker_config.app.clone();
        let failure_id = worker_config.id.clone();
        thread::Builder::new()
            .name("developer-central-terminal".into())
            .spawn(move || {
                if let Err(error) = run_session(worker_config, receiver, worker_sender, ready_tx) {
                    let _ = startup_error_tx.send(Err(error.clone()));
                    let _ = failure_app.emit(
                        "terminal://exit",
                        TerminalExit {
                            session_id: failure_id,
                            code: None,
                        },
                    );
                    eprintln!("Terminal session {worker_id}: {error}");
                }
            })
            .map_err(|error| format!("Could not start terminal thread: {error}"))?;

        ready_rx
            .recv_timeout(Duration::from_secs(10))
            .map_err(|error| format!("Terminal did not start: {error}"))??;
        *current = Some(SessionHandle {
            id: id.clone(),
            root,
            shell,
            sender,
        });
        Ok(id)
    }

    pub fn input(&self, session_id: &str, input: &str) -> Result<(), String> {
        if input.len() > 64 * 1024 {
            return Err("Terminal input is too large".into());
        }
        self.send(
            session_id,
            TerminalMessage::Input(input.as_bytes().to_vec()),
        )
    }

    pub fn resize(&self, session_id: &str, cols: u16, rows: u16) -> Result<(), String> {
        self.send(
            session_id,
            TerminalMessage::Resize {
                cols: cols.clamp(2, 400),
                rows: rows.clamp(2, 200),
            },
        )
    }

    pub fn scroll(&self, session_id: &str, delta: i32) -> Result<(), String> {
        self.send(
            session_id,
            TerminalMessage::Scroll(delta.clamp(-1000, 1000)),
        )
    }

    pub fn clear(&self, session_id: &str) -> Result<(), String> {
        self.send(session_id, TerminalMessage::Clear)
    }

    pub fn stop(&self, session_id: &str) -> Result<(), String> {
        let mut current = self
            .current
            .lock()
            .map_err(|_| "Terminal state is unavailable".to_string())?;
        let session = current
            .as_ref()
            .filter(|session| session.id == session_id)
            .ok_or_else(|| "That terminal session is no longer active".to_string())?;
        session
            .sender
            .send(TerminalMessage::Shutdown)
            .map_err(|error| format!("Could not stop terminal: {error}"))?;
        *current = None;
        Ok(())
    }

    fn send(&self, session_id: &str, message: TerminalMessage) -> Result<(), String> {
        let current = self
            .current
            .lock()
            .map_err(|_| "Terminal state is unavailable".to_string())?;
        let session = current
            .as_ref()
            .filter(|session| session.id == session_id)
            .ok_or_else(|| "That terminal session is no longer active".to_string())?;
        session
            .sender
            .send(message)
            .map_err(|error| format!("Could not communicate with terminal: {error}"))
    }
}

impl Drop for TerminalManager {
    fn drop(&mut self) {
        if let Ok(current) = self.current.get_mut() {
            if let Some(session) = current.take() {
                let _ = session.sender.send(TerminalMessage::Shutdown);
            }
        }
    }
}

fn session_is_alive(session: &SessionHandle) -> bool {
    let (reply_tx, reply_rx) = mpsc::sync_channel(1);
    session.sender.send(TerminalMessage::Ping(reply_tx)).is_ok()
        && reply_rx.recv_timeout(Duration::from_millis(250)).is_ok()
}

fn run_session(
    config: SessionConfig,
    receiver: Receiver<TerminalMessage>,
    sender: Sender<TerminalMessage>,
    ready: SyncSender<Result<(), String>>,
) -> Result<(), String> {
    let SessionConfig {
        app,
        id: session_id,
        root,
        shell,
        cols,
        rows,
    } = config;
    let mut terminal = Terminal::new(TerminalOptions {
        cols,
        rows,
        max_scrollback: SCROLLBACK_BYTES,
    })
    .map_err(|error| format!("Could not initialize Ghostty terminal: {error}"))?;
    let mut render_state =
        RenderState::new().map_err(|error| format!("Could not initialize renderer: {error}"))?;
    let pty_system = native_pty_system();
    let pair = pty_system
        .openpty(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|error| format!("Could not create terminal: {error}"))?;
    let mut pty_writer = pair
        .master
        .take_writer()
        .map_err(|error| format!("Could not open terminal input: {error}"))?;
    let mut pty_reader = pair
        .master
        .try_clone_reader()
        .map_err(|error| format!("Could not open terminal output: {error}"))?;
    let mut child = spawn_shell(pair.slave.as_ref(), &shell, &root)
        .map_err(|error| format!("Could not start shell: {error}"))?;
    drop(pair.slave);
    let output_sender = sender.clone();
    let reader = thread::Builder::new()
        .name("developer-central-terminal-reader".into())
        .spawn(move || {
            let mut buffer = [0u8; 16 * 1024];
            loop {
                match pty_reader.read(&mut buffer) {
                    Ok(0) => {
                        let _ = output_sender.send(TerminalMessage::PtyClosed(None));
                        break;
                    }
                    Ok(count) => {
                        if output_sender
                            .send(TerminalMessage::PtyOutput(buffer[..count].to_vec()))
                            .is_err()
                        {
                            return;
                        }
                    }
                    Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(error) => {
                        let _ =
                            output_sender.send(TerminalMessage::PtyClosed(Some(error.to_string())));
                        break;
                    }
                }
            }
        });
    if let Err(error) = reader {
        kill_and_reap(&mut child);
        return Err(format!("Could not start terminal reader: {error}"));
    }
    emit_frame(&app, &session_id, &mut terminal, &mut render_state)?;
    if let Err(error) = ready.send(Ok(())) {
        kill_and_reap(&mut child);
        return Err(format!("Could not report terminal startup: {error}"));
    }

    let session_result: Result<Option<u32>, String> = (|| {
        let mut exiting = false;
        let mut exit_code = None;
        while !exiting {
            let mut changed = false;
            match receiver.recv_timeout(OUTPUT_FRAME_INTERVAL) {
                Ok(message) => {
                    changed |= handle_message(
                        message,
                        pair.master.as_ref(),
                        &mut child,
                        &mut pty_writer,
                        &mut terminal,
                        &mut exiting,
                    )?;
                }
                Err(RecvTimeoutError::Disconnected) => exiting = true,
                Err(RecvTimeoutError::Timeout) => {}
            }

            while let Ok(message) = receiver.try_recv() {
                changed |= handle_message(
                    message,
                    pair.master.as_ref(),
                    &mut child,
                    &mut pty_writer,
                    &mut terminal,
                    &mut exiting,
                )?;
            }

            if changed {
                emit_frame(&app, &session_id, &mut terminal, &mut render_state)?;
            }
            if let Some(status) = child
                .try_wait()
                .map_err(|error| format!("Could not inspect shell process: {error}"))?
            {
                exit_code = Some(status.exit_code());
            }
        }
        Ok(exit_code)
    })();
    if session_result.is_err() {
        kill_and_reap(&mut child);
    }
    let mut exit_code = session_result?;
    if exit_code.is_none() {
        let _ = child.kill();
        exit_code = child.wait().ok().map(|status| status.exit_code());
    }
    let _ = app.emit(
        "terminal://exit",
        TerminalExit {
            session_id,
            code: exit_code,
        },
    );
    Ok(())
}

fn kill_and_reap(child: &mut Box<dyn Child + Send + Sync>) {
    let _ = child.kill();
    let _ = child.wait();
}

fn spawn_shell(
    slave: &dyn portable_pty::SlavePty,
    shell: &str,
    root: &Path,
) -> Result<Box<dyn Child + Send + Sync>, String> {
    let mut candidates = Vec::new();
    if !shell.is_empty() {
        candidates.push(shell.to_string());
    }
    if let Some(value) = std::env::var("SHELL")
        .ok()
        .filter(|value| !value.trim().is_empty())
    {
        if !candidates.contains(&value) {
            candidates.push(value);
        }
    }
    candidates.push(if cfg!(windows) {
        "powershell".into()
    } else {
        "sh".into()
    });

    let mut last_error = None;
    for program in candidates {
        let mut command = CommandBuilder::new(&program);
        command.cwd(root);
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        if !cfg!(windows) {
            command.arg("-l");
        }
        match slave.spawn_command(command) {
            Ok(child) => return Ok(child),
            Err(error) => last_error = Some(format!("{program}: {error}")),
        }
    }
    Err(last_error.unwrap_or_else(|| "No shell is configured".into()))
}

fn handle_message(
    message: TerminalMessage,
    master: &dyn MasterPty,
    child: &mut Box<dyn Child + Send + Sync>,
    writer: &mut Box<dyn Write + Send>,
    terminal: &mut Terminal,
    exiting: &mut bool,
) -> Result<bool, String> {
    let mut changed = false;
    match message {
        TerminalMessage::Input(bytes) => {
            writer
                .write_all(&bytes)
                .map_err(|error| format!("Could not write to terminal: {error}"))?;
            writer
                .flush()
                .map_err(|error| format!("Could not flush terminal input: {error}"))?;
        }
        TerminalMessage::Resize { cols, rows } => {
            let size = PtySize {
                cols,
                rows,
                pixel_width: 0,
                pixel_height: 0,
            };
            master
                .resize(size)
                .map_err(|error| format!("Could not resize terminal: {error}"))?;
            terminal
                .resize(cols, rows, 0, 0)
                .map_err(|error| format!("Could not resize Ghostty terminal: {error}"))?;
            changed = true;
        }
        TerminalMessage::Scroll(delta) => {
            terminal.scroll_viewport(ghostty_vt::terminal::ScrollViewport::Delta(delta as isize));
            changed = true;
        }
        TerminalMessage::Clear => {
            terminal.vt_write(b"\x1b[2J\x1b[H");
            changed = true;
        }
        TerminalMessage::Snapshot => changed = true,
        TerminalMessage::Ping(reply) => {
            let _ = reply.send(());
        }
        TerminalMessage::Shutdown => {
            child
                .kill()
                .map_err(|error| format!("Could not stop shell: {error}"))?;
            *exiting = true;
        }
        TerminalMessage::PtyOutput(bytes) => {
            terminal.vt_write(&bytes);
            for event in terminal.events() {
                if let ghostty_vt::terminal::Event::PtyWrite(bytes) = event {
                    writer
                        .write_all(&bytes)
                        .map_err(|error| format!("Could not answer terminal query: {error}"))?;
                    writer
                        .flush()
                        .map_err(|error| format!("Could not flush terminal response: {error}"))?;
                }
            }
            changed = true;
        }
        TerminalMessage::PtyClosed(error) => {
            if child
                .try_wait()
                .map_err(|error| format!("Could not inspect shell process: {error}"))?
                .is_some()
            {
                *exiting = true;
            } else {
                return Err(format!(
                    "Terminal output closed unexpectedly{}",
                    error
                        .map(|message| format!(": {message}"))
                        .unwrap_or_default()
                ));
            }
        }
    }
    Ok(changed)
}

fn emit_frame(
    app: &AppHandle,
    session_id: &str,
    terminal: &mut Terminal,
    render_state: &mut RenderState,
) -> Result<(), String> {
    let frame = render_frame(session_id, terminal, render_state)?;
    app.emit("terminal://frame", frame)
        .map_err(|error| format!("Could not update terminal display: {error}"))
}

fn render_frame(
    session_id: &str,
    terminal: &mut Terminal,
    render_state: &mut RenderState,
) -> Result<TerminalFrame, String> {
    let snapshot = render_state
        .update(terminal)
        .map_err(|error| format!("Could not read Ghostty render state: {error}"))?;
    let colors = snapshot
        .colors()
        .map_err(|error| format!("Could not read Ghostty colors: {error}"))?;
    let cursor = snapshot
        .cursor_viewport()
        .map_err(|error| format!("Could not read Ghostty cursor: {error}"))?;
    let cursor_visible = snapshot
        .cursor_visible()
        .map_err(|error| format!("Could not read Ghostty cursor: {error}"))?;
    let mut row_iterator =
        RowIterator::new().map_err(|error| format!("Could not create row iterator: {error}"))?;
    let mut cell_iterator =
        CellIterator::new().map_err(|error| format!("Could not create cell iterator: {error}"))?;
    let mut rows = Vec::new();
    let mut row_iteration = row_iterator
        .update(&snapshot)
        .map_err(|error| format!("Could not read Ghostty rows: {error}"))?;

    while let Some(row) = row_iteration.next() {
        let mut cells = Vec::new();
        let mut x = 0u16;
        let mut cell_iteration = cell_iterator
            .update(row)
            .map_err(|error| format!("Could not read Ghostty cells: {error}"))?;
        while let Some(cell) = cell_iteration.next() {
            let raw = cell
                .raw_cell()
                .map_err(|error| format!("Could not read terminal cell: {error}"))?;
            let wide = raw
                .wide()
                .map_err(|error| format!("Could not read terminal cell width: {error}"))?;
            let width = match wide {
                CellWide::Narrow => 1,
                CellWide::Wide => 2,
                CellWide::SpacerHead | CellWide::SpacerTail => 0,
            };
            let mut text = String::new();
            if width > 0 {
                cell.graphemes_utf8(&mut text)
                    .map_err(|error| format!("Could not read terminal text: {error}"))?;
            }
            if width > 0 && text.is_empty() {
                text.push(' ');
            }
            let style = cell
                .style()
                .map_err(|error| format!("Could not read terminal style: {error}"))?;
            let mut foreground = cell
                .fg_color()
                .map_err(|error| format!("Could not read terminal foreground: {error}"))?
                .unwrap_or(colors.foreground);
            let mut background = cell
                .bg_color()
                .map_err(|error| format!("Could not read terminal background: {error}"))?
                .unwrap_or(colors.background);
            if style.inverse {
                std::mem::swap(&mut foreground, &mut background);
            }
            cells.push(TerminalCell {
                x,
                width,
                text,
                foreground: color_css(foreground.r, foreground.g, foreground.b),
                background: color_css(background.r, background.g, background.b),
                bold: style.bold,
                faint: style.faint,
                italic: style.italic,
                underline: style.underline != Underline::None,
                strikethrough: style.strikethrough,
                invisible: style.invisible,
            });
            x = x.saturating_add(u16::from(width));
        }
        rows.push(TerminalRow { cells });
    }

    Ok(TerminalFrame {
        session_id: session_id.to_string(),
        rows,
        cursor_x: cursor.map(|point| point.x).unwrap_or_default(),
        cursor_y: cursor.map(|point| point.y).unwrap_or_default(),
        cursor_visible,
        foreground: color_css(
            colors.foreground.r,
            colors.foreground.g,
            colors.foreground.b,
        ),
        background: color_css(
            colors.background.r,
            colors.background.g,
            colors.background.b,
        ),
    })
}

fn color_css(red: u8, green: u8, blue: u8) -> String {
    format!("#{red:02x}{green:02x}{blue:02x}")
}
