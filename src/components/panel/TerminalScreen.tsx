import type { CSSProperties } from "react";
import type { TerminalFrame } from "@/types";

interface TerminalScreenProps {
  frame: TerminalFrame | null;
  onWheel: (delta: number) => void;
  emptyMessage: string;
}

export function TerminalScreen({ frame, onWheel, emptyMessage }: TerminalScreenProps) {
  if (!frame) {
    return <div className="terminal-screen__empty">{emptyMessage}</div>;
  }

  const style = {
    "--terminal-background": frame.background,
    "--terminal-foreground": frame.foreground,
  } as CSSProperties;

  return (
    <div
      className="terminal-screen"
      style={style}
      onWheel={(event) => {
        event.preventDefault();
        const delta =
          Math.sign(event.deltaY) * Math.max(1, Math.round(Math.abs(event.deltaY) / 40));
        onWheel(delta);
      }}
      role="region"
      aria-label="Interactive terminal screen"
    >
      {frame.rows.map((row, y) => (
        <div className="terminal-screen__row" key={y}>
          {row.cells.map((cell, index) => {
            const cursor =
              frame.cursorVisible &&
              y === frame.cursorY &&
              frame.cursorX >= cell.x &&
              frame.cursorX < cell.x + cell.width;
            const cellStyle = {
              color: cell.foreground,
              backgroundColor: cell.background,
              "--cell-width": `${cell.width}ch`,
            } as CSSProperties;
            const classes = [
              "terminal-screen__cell",
              cell.bold && "terminal-screen__cell--bold",
              cell.faint && "terminal-screen__cell--faint",
              cell.italic && "terminal-screen__cell--italic",
              cell.underline && "terminal-screen__cell--underline",
              cell.strikethrough && "terminal-screen__cell--strikethrough",
              cell.invisible && "terminal-screen__cell--invisible",
              cursor && "terminal-screen__cell--cursor",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <span className={classes} style={cellStyle} key={`${cell.x}-${index}`}>
                {cell.text}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
