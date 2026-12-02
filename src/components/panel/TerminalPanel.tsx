import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import * as backend from "@/services/backend";
import { useAppStore } from "@/state/store";
import { TerminalScreen } from "@/components/panel/TerminalScreen";
import type { TerminalFrame } from "@/types";

type TerminalView = "shell" | "agent";

const KEY_SEQUENCES: Record<string, string> = {
  ArrowUp: "\u001b[A",
  ArrowDown: "\u001b[B",
  ArrowRight: "\u001b[C",
  ArrowLeft: "\u001b[D",
  Home: "\u001b[H",
  End: "\u001b[F",
  Insert: "\u001b[2~",
  Delete: "\u001b[3~",
  PageUp: "\u001b[5~",
  PageDown: "\u001b[6~",
  F1: "\u001bOP",
  F2: "\u001bOQ",
  F3: "\u001bOR",
  F4: "\u001bOS",
  F5: "\u001b[15~",
  F6: "\u001b[17~",
  F7: "\u001b[18~",
  F8: "\u001b[19~",
  F9: "\u001b[20~",
  F10: "\u001b[21~",
  F11: "\u001b[23~",
  F12: "\u001b[24~",
};

function controlCharacter(key: string): string | null {
  if (key === " ") return "\0";
  if (/^[a-z]$/i.test(key)) {
    return String.fromCharCode(key.toUpperCase().charCodeAt(0) - 64);
  }
  if (key === "[") return "\u001b";
  if (key === "\\") return "\u001c";
  if (key === "]") return "\u001d";
  if (key === "^") return "\u001e";
  if (key === "_") return "\u001f";
  return null;
}

function terminalSize(element: HTMLElement | null, fontSize: number) {
  if (!element) return { cols: 80, rows: 24 };
  const size = Math.max(8, fontSize);
  return {
    cols: Math.max(2, Math.floor((element.clientWidth - 24) / (size * 0.61))),
    rows: Math.max(2, Math.floor((element.clientHeight - 16) / (size * 1.35))),
  };
}

function frameBelongsToSession(frameRef: { current: TerminalFrame | null }, sessionId: string) {
  return frameRef.current?.sessionId === sessionId;
}

/** Persistent PTY shell rendered from libghostty-vt frames. */
export function TerminalPanel() {
  const lines = useAppStore((state) => state.terminalLines);
  const history = useAppStore((state) => state.terminalHistory);
  const cwd = useAppStore((state) => state.terminalCwd);
  const runTerminal = useAppStore((state) => state.runTerminal);
  const writeTerminalInput = useAppStore((state) => state.writeTerminalInput);
  const terminalRunning = useAppStore((state) => state.terminalRunning);
  const terminateTerminal = useAppStore((state) => state.terminateTerminal);
  const clearTerminal = useAppStore((state) => state.clearTerminal);
  const project = useAppStore((state) => state.project);
  const fontSize = useAppStore((state) => state.settings.terminal.fontSize);
  const shell = useAppStore((state) => state.settings.terminal.shell);
  const focusToken = useAppStore((state) => state.terminalFocusToken);

  const [view, setView] = useState<TerminalView>("shell");
  const [frame, setFrame] = useState<TerminalFrame | null>(null);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [shellExited, setShellExited] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [value, setValue] = useState("");
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sessionRef = useRef<string | null>(null);
  const frameRef = useRef<TerminalFrame | null>(null);
  const startingSessionRef = useRef(false);
  const exitedDuringStartRef = useRef(new Set<string>());
  const sizeRef = useRef("");

  useEffect(() => {
    const element = outputRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lines, view]);

  useEffect(() => {
    if (focusToken > 0) inputRef.current?.focus();
  }, [focusToken]);

  useEffect(() => {
    if (view === "shell") inputRef.current?.focus();
  }, [view]);

  useEffect(() => {
    if (!backend.isDesktop) return;
    let active = true;
    let unlistenFrame: (() => void) | undefined;
    let unlistenExit: (() => void) | undefined;
    const currentSession = sessionRef;
    currentSession.current = null;
    frameRef.current = null;
    setStarting(true);
    setSessionId(null);
    setFrame(null);
    setShellExited(false);
    setError(null);

    const connect = async () => {
      try {
        const stopFrame = await backend.onTerminalFrame((nextFrame) => {
          if (!active) return;
          if (currentSession.current && currentSession.current !== nextFrame.sessionId) return;
          currentSession.current = nextFrame.sessionId;
          frameRef.current = nextFrame;
          setFrame(nextFrame);
        });
        if (!active) {
          stopFrame();
          return;
        }
        unlistenFrame = stopFrame;
        const stopExit = await backend.onTerminalExit((exit) => {
          if (active) {
            if (startingSessionRef.current) exitedDuringStartRef.current.add(exit.sessionId);
            if (currentSession.current === exit.sessionId) {
              setShellExited(true);
              setSessionId(null);
              currentSession.current = null;
            }
          }
        });
        if (!active) {
          stopExit();
          unlistenFrame?.();
          unlistenFrame = undefined;
          return;
        }
        unlistenExit = stopExit;
        startingSessionRef.current = true;
        exitedDuringStartRef.current.clear();
        const id = await backend.startTerminalSession(shell, 80, 24);
        if (!active) return;
        startingSessionRef.current = false;
        if (exitedDuringStartRef.current.has(id)) {
          currentSession.current = null;
          setSessionId(null);
          setStarting(false);
          setShellExited(true);
          return;
        }
        currentSession.current = id;
        setSessionId(id);
        setStarting(false);
        setShellExited(false);
        if (!frameBelongsToSession(frameRef, id)) {
          frameRef.current = null;
          setFrame(null);
        }
        setError(null);
      } catch (cause) {
        if (active) {
          startingSessionRef.current = false;
          setStarting(false);
          setError(backend.errorMessage(cause));
        }
      }
    };

    void connect();
    return () => {
      active = false;
      startingSessionRef.current = false;
      unlistenFrame?.();
      unlistenExit?.();
    };
  }, [project?.path, shell]);

  useEffect(() => {
    const screen = screenRef.current;
    if (!screen || !sessionId) return;
    sizeRef.current = "";
    const resize = () => {
      const { cols, rows } = terminalSize(screen, fontSize);
      const size = `${cols}x${rows}`;
      if (size === sizeRef.current) return;
      sizeRef.current = size;
      void backend.resizeInteractiveTerminal(sessionId, cols, rows).catch((cause) => {
        setError(backend.errorMessage(cause));
      });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(screen);
    resize();
    return () => observer.disconnect();
  }, [sessionId, fontSize, view]);

  const send = useCallback(async (input: string) => {
    const id = sessionRef.current;
    if (!id || !input) return;
    try {
      await backend.writeInteractiveTerminal(id, input);
    } catch (cause) {
      setError(backend.errorMessage(cause));
    }
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.ctrlKey && !event.altKey && !event.metaKey) {
      const control = controlCharacter(event.key);
      if (control !== null) {
        event.preventDefault();
        void send(control);
        return;
      }
    }
    let sequence = KEY_SEQUENCES[event.key];
    if (event.key === "Enter") sequence = "\r";
    else if (event.key === "Backspace") sequence = "\u007f";
    else if (event.key === "Tab") sequence = event.shiftKey ? "\u001b[Z" : "\t";
    else if (event.key === "Escape") sequence = "\u001b";
    if (sequence) {
      event.preventDefault();
      void send(sequence);
      return;
    }
    if (event.altKey && event.key.length === 1) {
      event.preventDefault();
      void send(`\u001b${event.key}`);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const command = value;
    setValue("");
    setHistoryIndex(null);
    if (terminalRunning) {
      void writeTerminalInput(`${command}\n`);
    } else {
      void runTerminal(command);
    }
  };

  const onAgentKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (history.length === 0) return;
      const next = historyIndex === null ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(next);
      setValue(history[next]);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      if (historyIndex === null) return;
      const next = historyIndex + 1;
      if (next >= history.length) {
        setHistoryIndex(null);
        setValue("");
      } else {
        setHistoryIndex(next);
        setValue(history[next]);
      }
    }
  };

  const style = { "--terminal-font-size": `${fontSize}px` } as CSSProperties;
  const screenStyle = {
    "--terminal-background": frame?.background,
  } as CSSProperties;
  const emptyMessage = !backend.isDesktop
    ? "Open the desktop app to use the terminal."
    : starting
      ? "Starting interactive terminal…"
      : shellExited
        ? "Shell exited."
        : "Terminal unavailable.";
  const stopShell = async () => {
    const id = sessionRef.current;
    if (!id) return;
    try {
      await backend.stopTerminalSession(id);
      setSessionId(null);
      sessionRef.current = null;
      setShellExited(true);
    } catch (cause) {
      setError(backend.errorMessage(cause));
    }
  };
  const clearScreen = async () => {
    const id = sessionRef.current;
    if (!id) return;
    try {
      await backend.clearInteractiveTerminal(id);
    } catch (cause) {
      setError(backend.errorMessage(cause));
    }
  };
  const startShell = async () => {
    const { cols, rows } = terminalSize(screenRef.current, fontSize);
    startingSessionRef.current = true;
    exitedDuringStartRef.current.clear();
    setStarting(true);
    sessionRef.current = null;
    frameRef.current = null;
    try {
      setFrame(null);
      setShellExited(false);
      const id = await backend.startTerminalSession(shell, cols, rows);
      startingSessionRef.current = false;
      if (exitedDuringStartRef.current.has(id)) {
        sessionRef.current = null;
        setSessionId(null);
        setStarting(false);
        setShellExited(true);
        return;
      }
      sessionRef.current = id;
      setSessionId(id);
      setStarting(false);
      if (!frameBelongsToSession(frameRef, id)) {
        frameRef.current = null;
        setFrame(null);
      }
      setError(null);
    } catch (cause) {
      startingSessionRef.current = false;
      setStarting(false);
      setError(backend.errorMessage(cause));
    }
  };

  return (
    <div className="terminal" style={style}>
      <div className="terminal-toolbar" role="tablist" aria-label="Terminal views">
        <button
          className={`terminal-toolbar__tab ${view === "shell" ? "terminal-toolbar__tab--active" : ""}`}
          role="tab"
          aria-selected={view === "shell"}
          onClick={() => setView("shell")}
        >
          Shell
        </button>
        <button
          className={`terminal-toolbar__tab ${view === "agent" ? "terminal-toolbar__tab--active" : ""}`}
          role="tab"
          aria-selected={view === "agent"}
          onClick={() => setView("agent")}
        >
          Agent command log
        </button>
        {view === "shell" ? (
          <div className="terminal-toolbar__actions">
            <button type="button" onClick={() => void clearScreen()} disabled={!sessionId}>
              Clear screen
            </button>
            <button type="button" onClick={() => void stopShell()} disabled={!sessionId}>
              Stop shell
            </button>
            {!sessionId && !starting && backend.isDesktop ? (
              <button type="button" onClick={() => void startShell()}>
                Start shell
              </button>
            ) : null}
          </div>
        ) : (
          <div className="terminal-toolbar__actions">
            {terminalRunning ? (
              <button type="button" onClick={() => void terminateTerminal()}>
                Stop command
              </button>
            ) : null}
            <button type="button" onClick={clearTerminal}>
              Clear log
            </button>
          </div>
        )}
      </div>
      {error ? <div className="terminal__error" role="alert">{error}</div> : null}
      {view === "shell" ? (
        <div
          className="terminal__screen-wrap"
          ref={screenRef}
          style={screenStyle}
          onClick={() => inputRef.current?.focus()}
        >
          <TerminalScreen
            frame={frame}
            emptyMessage={emptyMessage}
            onWheel={(delta) => {
              const id = sessionRef.current;
              if (id) void backend.scrollInteractiveTerminal(id, delta);
            }}
          />
          <textarea
            ref={inputRef}
            className="terminal__keyboard-input"
            onKeyDown={onKeyDown}
            onInput={(event) => {
              const inputEvent = event.nativeEvent as InputEvent;
              const target = event.currentTarget;
              if (inputEvent.isComposing || !target.value) return;
              const input = target.value;
              target.value = "";
              void send(input);
            }}
            aria-label="Interactive terminal input"
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {shellExited ? <div className="terminal__status">Shell exited.</div> : null}
        </div>
      ) : (
        <>
          <div className="terminal__output" ref={outputRef} aria-live="polite">
            {lines.map((line) => (
              <pre key={line.id} className={`terminal-line terminal-line--${line.kind}`}>
                {line.text}
              </pre>
            ))}
          </div>
          <form className="terminal__input-row" onSubmit={submit}>
            <span className="terminal__prompt" title={project?.path}>
              {cwd || project?.name || "no-project"} $
            </span>
            <input
              className="terminal__input"
              value={value}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={onAgentKeyDown}
              placeholder={
                terminalRunning
                  ? "Type input for the running command…"
                  : "ls, git status, cat README.md…"
              }
              aria-label="Agent command"
              spellCheck={false}
              autoComplete="off"
            />
          </form>
        </>
      )}
    </div>
  );
}
