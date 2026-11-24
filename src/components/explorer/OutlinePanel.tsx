import { useDeferredValue, useMemo } from "react";
import { Icon } from "@/components/ui/Icon";
import { getActiveEditorView, revealLine } from "@/editor/bridge";
import { extractSymbols } from "@/lib/symbols";
import { useAppStore } from "@/state/store";
import type { SymbolEntry } from "@/lib/symbols";

/** Jump the editor to a symbol's line. */
export function revealSymbol(symbol: SymbolEntry): void {
  const view = getActiveEditorView();
  if (view) revealLine(view, symbol.line, symbol.column);
}

/** Outline of the active file: symbols from a lightweight language scan. */
export function OutlinePanel() {
  const tabs = useAppStore((state) => state.tabs);
  const activeTabId = useAppStore((state) => state.activeTabId);
  const activeTab = tabs.find((tab) => tab.id === activeTabId) ?? null;

  // Deferred so extracting symbols from a large file never blocks a keystroke.
  const content = useDeferredValue(activeTab?.content ?? "");
  const language = activeTab?.language ?? "plaintext";
  const symbols = useMemo(() => extractSymbols(language, content), [language, content]);

  if (!activeTab) {
    return (
      <div className="outline-panel">
        <div className="panel-heading">
          <span className="panel-heading__title">Outline</span>
        </div>
        <div className="empty-state">
          <span className="empty-state__icon">
            <Icon name="file-code" size={20} />
          </span>
          <span className="empty-state__title">No file open</span>
          <span>Open a file to see its symbols.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="outline-panel">
      <div className="panel-heading">
        <span className="panel-heading__title">Outline</span>
        <span className="chip">{symbols.length}</span>
      </div>
      {symbols.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state__icon">
            <Icon name="file-code" size={20} />
          </span>
          <span className="empty-state__title">No symbols found</span>
          <span>Outline works for common source files and Markdown headings.</span>
        </div>
      ) : (
        <div className="outline-list">
          {symbols.map((symbol) => (
            <button
              key={`${symbol.kind}-${symbol.name}-${symbol.line}`}
              className="outline-item"
              onClick={() => revealSymbol(symbol)}
              title={`${symbol.kind} at line ${symbol.line}`}
            >
              <span className="outline-item__kind">{symbol.kind}</span>
              <span className="outline-item__name">{symbol.name}</span>
              <span className="outline-item__line">{symbol.line}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
