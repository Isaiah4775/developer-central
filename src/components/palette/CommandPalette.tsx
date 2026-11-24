import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { COMMANDS } from "@/commands/registry";
import { Icon, type IconName } from "@/components/ui/Icon";
import { formatShortcut } from "@/lib/keys";
import { revealSymbol } from "@/components/explorer/OutlinePanel";
import { searchFiles } from "@/services/backend";
import { extractSymbols, filterSymbols } from "@/lib/symbols";
import { useAppStore } from "@/state/store";
import { usePluginStore } from "@/state/pluginStore";
import type { SearchHit } from "@/types";

const CATEGORY_ICONS: Record<string, IconName> = {
  Project: "folder",
  File: "file",
  View: "panel-left",
  Editor: "file-code",
  Terminal: "terminal",
  Git: "git",
  Theme: "sun",
  Help: "info",
};

interface PaletteItem {
  key: string;
  title: string;
  meta: string;
  shortcut?: string;
  icon: IconName;
  run: () => void;
}

function buildCommands(query: string): PaletteItem[] {
  const needle = query.trim().toLowerCase();
  const state = useAppStore.getState();

  const all = [...COMMANDS, ...usePluginStore.getState().commands];
  return all.filter((command) => {
    if (command.when && !command.when(state)) return false;
    if (!needle) return true;
    const haystack = `${command.title} ${command.category} ${command.hint ?? ""}`.toLowerCase();
    return haystack.includes(needle);
  }).map((command) => ({
    key: command.id,
    title: command.title,
    meta: command.hint ?? command.category,
    shortcut: command.shortcut,
    icon: CATEGORY_ICONS[command.category] ?? "terminal",
    run: () => void command.run(),
  }));
}

/**
 * Cmd/Ctrl+K for commands, Cmd/Ctrl+P for files. One component, two modes, so
 * the keyboard model stays identical in both.
 */
export function CommandPalette() {
  const open = useAppStore((state) => state.paletteOpen);
  const mode = useAppStore((state) => state.paletteMode);
  const project = useAppStore((state) => state.project);
  const closePalette = useAppStore((state) => state.closePalette);
  const openFile = useAppStore((state) => state.openFile);

  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [fileHits, setFileHits] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    setFileHits([]);
    setSearching(false);
  }, [open, mode]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, mode]);

  useEffect(() => {
    if (!open || mode !== "files" || !project) {
      setFileHits([]);
      return;
    }
    const needle = query.trim();
    if (!needle) {
      setFileHits([]);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      searchFiles(needle)
        .then((hits) => {
          if (!cancelled) setFileHits(hits);
        })
        .catch(() => {
          if (!cancelled) setFileHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 140);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, mode, query, project]);

  const symbolItems = useMemo<PaletteItem[]>(() => {
    if (mode !== "symbols") return [];
    const app = useAppStore.getState();
    const tab = app.tabs.find((item) => item.id === app.activeTabId);
    if (!tab) return [];
    return filterSymbols(extractSymbols(tab.language, tab.content), query).map((symbol) => ({
      key: `${symbol.kind}-${symbol.name}-${symbol.line}`,
      title: symbol.name,
      meta: `${symbol.kind} · line ${symbol.line}`,
      icon: "file-code" as IconName,
      run: () => revealSymbol(symbol),
    }));
  }, [mode, query]);

  const items: PaletteItem[] =
    mode === "commands"
      ? buildCommands(query)
      : mode === "files"
        ? fileHits.map((hit) => ({
            key: hit.path,
            title: hit.name,
            meta: hit.dir || "project root",
            icon: "file",
            run: () => void openFile(hit.path),
          }))
        : symbolItems;

  const index = Math.min(activeIndex, Math.max(items.length - 1, 0));

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [index, items.length]);

  if (!open) return null;

  const execute = (item: PaletteItem) => {
    closePalette();
    item.run();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex(Math.min(index + 1, Math.max(items.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex(Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      const item = items[index];
      if (item) execute(item);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
    }
  };

  return (
    <div className="overlay overlay--palette" onMouseDown={closePalette}>
      <div
        className="palette"
        role="dialog"
        aria-modal="true"
        aria-label={
          mode === "commands"
            ? "Command palette"
            : mode === "files"
              ? "Go to file"
              : "Go to symbol"
        }
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="palette__input-row">
          <Icon
            name={mode === "commands" ? "terminal" : mode === "files" ? "search" : "file-code"}
            size={16}
          />
          <input
            className="palette__input"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder={
              mode === "commands"
                ? "Type a command…"
                : mode === "files"
                  ? "Search files by name…"
                  : "Go to symbol in the active file…"
            }
            aria-label={
              mode === "commands"
                ? "Search commands"
                : mode === "files"
                  ? "Search files"
                  : "Search symbols"
            }
            autoFocus
            spellCheck={false}
          />
          <kbd>esc</kbd>
        </div>

        <div className="palette__list">
          {items.length === 0 ? (
            <p className="palette__empty">
              {mode === "files"
                ? !project
                  ? "Open a project to search its files."
                  : query.trim()
                    ? searching
                      ? "Searching…"
                      : "No files match your search."
                    : "Type to search files in this project."
                : mode === "symbols"
                  ? "No symbols match in this file."
                  : "No commands match your search."}
            </p>
          ) : null}

          {items.map((item, itemIndex) => (
            <button
              key={item.key}
              ref={itemIndex === index ? activeRef : undefined}
              className={`palette-item ${itemIndex === index ? "palette-item--active" : ""}`.trim()}
              onMouseMove={() => setActiveIndex(itemIndex)}
              onClick={() => execute(item)}
            >
              <span className="palette-item__icon">
                <Icon name={item.icon} size={14} />
              </span>
              <span className="palette-item__main">
                <span className="palette-item__title">{item.title}</span>
                <span className="palette-item__meta">{item.meta}</span>
              </span>
              {item.shortcut ? <kbd>{formatShortcut(item.shortcut)}</kbd> : null}
            </button>
          ))}
        </div>

        <div className="palette__footer">
          <span>
            {mode === "commands" ? "Commands" : mode === "files" ? "Files" : "Symbols"}
          </span>
          <span>↑↓ navigate · ↩ run · esc close</span>
        </div>
      </div>
    </div>
  );
}
