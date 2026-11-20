import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useAppStore } from "@/state/store";

/** Terminal surface. Commands execute through the configured native shell. */
export function TerminalPanel() {
  const lines = useAppStore((state) => state.terminalLines);
  const history = useAppStore((state) => state.terminalHistory);
  const cwd = useAppStore((state) => state.terminalCwd);
  const runTerminal = useAppStore((state) => state.runTerminal);
  const writeTerminalInput = useAppStore((state) => state.writeTerminalInput);
  const terminalRunning = useAppStore((state) => state.terminalRunning);
  const project = useAppStore((state) => state.project);
  const fontSize = useAppStore((state) => state.settings.terminal.fontSize);
  const focusToken = useAppStore((state) => state.terminalFocusToken);

  const [value, setValue] = useState("");
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const outputRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const element = outputRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [lines]);

  // Toggling the panel or its Terminal tab hands focus straight to the prompt.
  useEffect(() => {
    if (focusToken > 0) inputRef.current?.focus();
  }, [focusToken]);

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

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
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

  return (
    <div className="terminal" style={style}>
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
          ref={inputRef}
          className="terminal__input"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={terminalRunning ? "Type input for the running command…" : "ls, git status, cat README.md…"}
          aria-label="Terminal command"
          spellCheck={false}
          autoComplete="off"
        />
      </form>
    </div>
  );
}
