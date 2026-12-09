import { gotoLine, openSearchPanel } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";
import { getActiveEditorView } from "@/editor/bridge";
import {
  isValidIdentifier,
  pickDefinition,
  wordAt,
  wordOccurrences,
} from "@/lib/navigation";
import * as backend from "@/services/backend";
import { useAiStore } from "@/state/aiStore";
import { promptDialog } from "@/state/dialogs";
import { useAppStore } from "@/state/store";
import type { AppStore } from "@/state/store";

export interface AppCommand {
  id: string;
  title: string;
  category:
    | "Project"
    | "File"
    | "View"
    | "Editor"
    | "Terminal"
    | "Git"
    | "AI"
    | "Theme"
    | "Help";
  hint?: string;
  shortcut?: string;
  when?: (state: AppStore) => boolean;
  run: () => void | Promise<void>;
}

const hasProject = (state: AppStore): boolean => state.project !== null;
const hasTab = (state: AppStore): boolean => state.activeTabId !== null;

/** Token under the cursor, plus the line/column, in the active editor. */
function symbolAtCursor(view: EditorView): { word: string; line: number; column: number } | null {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  const column = head - line.from + 1;
  const word = wordAt(view.state.doc.toString(), line.number, column);
  return word ? { word, line: line.number, column } : null;
}

/**
 * Jump to the declaration of the identifier under the cursor. Uses project
 * content search plus per-language declaration patterns rather than a language
 * server, so it finds a declaration keyword on the hit line.
 */
export async function goToDefinition(): Promise<void> {
  const store = useAppStore.getState();
  const view = getActiveEditorView();
  if (!view) {
    store.toast("info", "Open a file to use this command");
    return;
  }
  const tab = store.tabs.find((item) => item.id === store.activeTabId);
  const symbol = symbolAtCursor(view);
  if (!tab || !symbol) {
    store.toast("info", "Put the cursor on a name first");
    return;
  }

  try {
    const hits = await backend.searchProject(symbol.word);
    const definition = pickDefinition(
      hits.filter((hit) => hit.text.includes(symbol.word)),
      symbol.word,
      tab.language,
      tab.path,
    );
    if (!definition) {
      store.toast("info", `No declaration of ${symbol.word} found in this project`);
      return;
    }
    const column = definition.text.indexOf(symbol.word) + 1;
    await store.openFileAt(definition.path, definition.line, column > 0 ? column : 1);
  } catch (error) {
    store.toast("error", backend.errorMessage(error));
  }
}

/**
 * Rename the identifier under the cursor throughout the open buffer. Scoped to
 * the open file on purpose: a project-wide text rename without a language
 * server would rewrite strings and comments in other files.
 */
async function renameSymbol(): Promise<void> {
  const store = useAppStore.getState();
  const view = getActiveEditorView();
  if (!view) {
    store.toast("info", "Open a file to use this command");
    return;
  }
  const symbol = symbolAtCursor(view);
  if (!symbol) {
    store.toast("info", "Put the cursor on a name first");
    return;
  }

  const text = view.state.doc.toString();
  const spans = wordOccurrences(text, symbol.word);
  const next = await promptDialog({
    title: `Rename ${symbol.word}`,
    message: `${spans.length} occurrence${spans.length === 1 ? "" : "s"} in this file will be renamed.`,
    label: "New name",
    initial: symbol.word,
    confirmLabel: "Rename",
  });
  if (!next || next === symbol.word) return;
  if (!isValidIdentifier(next)) {
    store.toast("error", "That is not a valid identifier");
    return;
  }

  view.dispatch({
    changes: spans.map((span) => ({ from: span.from, to: span.to, insert: next })),
    selection: { anchor: spans[0]?.from ?? view.state.selection.main.head },
    scrollIntoView: true,
  });
  view.focus();
  store.toast("success", `Renamed ${spans.length} occurrence${spans.length === 1 ? "" : "s"}`);
}

function withEditor(action: (view: EditorView) => void): void {
  const view = getActiveEditorView();
  if (!view) {
    useAppStore.getState().toast("info", "Open a file to use this command");
    return;
  }
  view.focus();
  action(view);
}

function cycleTab(delta: number): void {
  const { tabs, activeTabId, setActiveTab } = useAppStore.getState();
  if (tabs.length < 2) return;
  const index = tabs.findIndex((tab) => tab.id === activeTabId);
  const next = (index + delta + tabs.length) % tabs.length;
  setActiveTab(tabs[next].id);
}

async function newFile(): Promise<void> {
  const state = useAppStore.getState();
  if (!state.project) {
    await state.openProject();
    return;
  }
  const active = state.tabs.find((tab) => tab.id === state.activeTabId);
  const parent = active && active.path.includes("/")
    ? active.path.slice(0, active.path.lastIndexOf("/"))
    : "";
  const name = await promptDialog({
    title: "New file",
    message: parent ? `Inside ${parent}/` : "Inside the project root",
    label: "File name",
    initial: "untitled.md",
    confirmLabel: "Create",
  });
  if (!name) return;
  await state.createFile(parent || null, name);
}

async function newFolder(): Promise<void> {
  const state = useAppStore.getState();
  if (!state.project) {
    await state.openProject();
    return;
  }
  const active = state.tabs.find((tab) => tab.id === state.activeTabId);
  const parent = active && active.path.includes("/")
    ? active.path.slice(0, active.path.lastIndexOf("/"))
    : "";
  const name = await promptDialog({
    title: "New folder",
    message: parent ? `Inside ${parent}/` : "Inside the project root",
    label: "Folder name",
    initial: "new-folder",
    confirmLabel: "Create",
  });
  if (!name) return;
  await state.createDirectory(parent || null, name);
}

export const COMMANDS: AppCommand[] = [
  {
    id: "palette.commands",
    title: "Command palette",
    category: "View",
    hint: "Search and run every app action",
    shortcut: "Mod+K",
    run: () => useAppStore.getState().openPalette("commands"),
  },
  {
    id: "palette.files",
    title: "Go to file…",
    category: "File",
    hint: "Quick-open any file in the project",
    shortcut: "Mod+P",
    when: hasProject,
    run: () => useAppStore.getState().openPalette("files"),
  },
  {
    id: "project.open",
    title: "Open folder…",
    category: "Project",
    shortcut: "Mod+O",
    run: () => useAppStore.getState().openProject(),
  },
  {
    id: "project.refresh",
    title: "Refresh explorer",
    category: "Project",
    shortcut: "Mod+Alt+R",
    when: hasProject,
    run: () => useAppStore.getState().refreshTree(""),
  },
  {
    id: "project.close",
    title: "Close project",
    category: "Project",
    shortcut: "Mod+Alt+W",
    when: hasProject,
    run: () => useAppStore.getState().closeProject(),
  },
  {
    id: "file.new",
    title: "New file…",
    category: "File",
    shortcut: "Mod+N",
    run: newFile,
  },
  {
    id: "file.newFolder",
    title: "New folder…",
    category: "File",
    run: newFolder,
  },
  {
    id: "file.save",
    title: "Save file",
    category: "File",
    shortcut: "Mod+S",
    when: hasTab,
    run: () => useAppStore.getState().saveTab(),
  },
  {
    id: "file.saveAll",
    title: "Save all files",
    category: "File",
    shortcut: "Mod+Alt+S",
    when: hasTab,
    run: () => useAppStore.getState().saveAll(),
  },
  {
    id: "file.reload",
    title: "Reload file from disk",
    category: "File",
    hint: "Discard editor changes and take the version on disk",
    when: hasTab,
    run: () => useAppStore.getState().reloadTab(),
  },
  {
    id: "file.close",
    title: "Close editor",
    category: "File",
    shortcut: "Mod+W",
    when: hasTab,
    run: () => {
      const state = useAppStore.getState();
      if (state.activeTabId) void state.closeTab(state.activeTabId);
    },
  },
  {
    id: "file.closeOthers",
    title: "Close other editors",
    category: "File",
    when: hasTab,
    run: () => {
      const state = useAppStore.getState();
      if (state.activeTabId) void state.closeOtherTabs(state.activeTabId);
    },
  },
  {
    id: "tab.next",
    title: "Next editor",
    category: "View",
    shortcut: "Mod+Alt+ArrowRight",
    when: hasTab,
    run: () => cycleTab(1),
  },
  {
    id: "tab.prev",
    title: "Previous editor",
    category: "View",
    shortcut: "Mod+Alt+ArrowLeft",
    when: hasTab,
    run: () => cycleTab(-1),
  },
  {
    id: "view.explorer",
    title: "Show project explorer",
    category: "View",
    shortcut: "Mod+Shift+E",
    run: () => {
      const state = useAppStore.getState();
      if (!state.sidebarVisible) state.toggleSidebar();
    },
  },
  {
    id: "view.search",
    title: "Search files in project",
    category: "View",
    shortcut: "Mod+Shift+F",
    when: hasProject,
    run: () => useAppStore.getState().showPanel("search"),
  },
  {
    id: "view.git",
    title: "Show source control",
    category: "View",
    shortcut: "Mod+Shift+G",
    run: () => useAppStore.getState().showPanel("git"),
  },
  {
    id: "view.sidebar",
    title: "Toggle sidebar",
    category: "View",
    shortcut: "Mod+B",
    run: () => useAppStore.getState().toggleSidebar(),
  },
  {
    id: "view.terminal",
    title: "Toggle terminal",
    category: "View",
    shortcut: "Mod+`",
    run: () => useAppStore.getState().togglePanel(),
  },
  {
    id: "view.problems",
    title: "Show problems panel",
    category: "View",
    run: () => useAppStore.getState().showPanel("problems"),
  },
  {
    id: "view.output",
    title: "Show output panel",
    category: "View",
    run: () => useAppStore.getState().showPanel("output"),
  },
  {
    id: "ai.toggle",
    title: "Toggle AI chat",
    category: "AI",
    shortcut: "Mod+Shift+A",
    run: () => useAppStore.getState().toggleAi(),
  },
  {
    id: "ai.newChat",
    title: "AI: new chat",
    category: "AI",
    run: () => {
      useAppStore.getState().setAiOpen(true);
      useAiStore.getState().newChat();
    },
  },
  {
    id: "ai.expand",
    title: "AI: expand chats to the main area",
    category: "AI",
    shortcut: "Mod+Alt+A",
    run: () => {
      const app = useAppStore.getState();
      app.setAiOpen(true);
      app.toggleChatFullscreen();
    },
  },
  {
    id: "ai.stop",
    title: "AI: stop response",
    category: "AI",
    when: () => {
      const ai = useAiStore.getState();
      return Boolean(ai.activeId && ai.runs[ai.activeId]?.streaming);
    },
    run: () => {
      void useAiStore.getState().stop();
    },
  },
  {
    id: "ai.regenerate",
    title: "AI: regenerate last reply",
    category: "AI",
    when: () => {
      const ai = useAiStore.getState();
      return ai.activeId !== null && !ai.runs[ai.activeId]?.streaming;
    },
    run: () => {
      useAppStore.getState().setAiOpen(true);
      void useAiStore.getState().retry();
    },
  },
  {
    id: "view.settings",
    title: "Open settings",
    category: "View",
    shortcut: "Mod+,",
    run: () => useAppStore.getState().setSettingsOpen(true),
  },
  {
    id: "editor.search",
    title: "Find in file",
    category: "Editor",
    shortcut: "Mod+F",
    when: hasTab,
    run: () => withEditor((view) => openSearchPanel(view)),
  },
  {
    id: "editor.gotoLine",
    title: "Go to line…",
    category: "Editor",
    shortcut: "Mod+G",
    when: hasTab,
    run: () => withEditor((view) => gotoLine(view)),
  },
  {
    id: "editor.gotoSymbol",
    title: "Go to symbol in file…",
    category: "Editor",
    hint: "Jump to a function, class, type or heading in the active file",
    shortcut: "Mod+Shift+O",
    when: hasTab,
    run: () => useAppStore.getState().openPalette("symbols"),
  },
  {
    id: "editor.definition",
    title: "Go to definition",
    category: "Editor",
    hint: "Find the declaration of the name under the cursor (project search)",
    shortcut: "F12",
    when: hasTab,
    run: () => void goToDefinition(),
  },
  {
    id: "editor.rename",
    title: "Rename symbol in file…",
    category: "Editor",
    hint: "Rename every whole-word occurrence in the open file",
    shortcut: "F2",
    when: hasTab,
    run: () => void renameSymbol(),
  },
  {
    id: "editor.format",
    title: "Format document",
    category: "Editor",
    hint: "Run the project's formatter (prettier, rustfmt, black, gofmt, shfmt)",
    shortcut: "Mod+Alt+L",
    when: hasTab,
    run: () => void useAppStore.getState().formatTab(),
  },
  {
    id: "editor.toggleVim",
    title: "Toggle Vim keybindings",
    category: "Editor",
    run: () => {
      const state = useAppStore.getState();
      state.updateSettings((current) => ({
        ...current,
        editor: { ...current.editor, vimMode: !current.editor.vimMode },
      }));
      state.toast(
        "info",
        `Vim bindings ${state.settings.editor.vimMode ? "off" : "on"}`,
      );
    },
  },
  {
    id: "editor.toggleMinimap",
    title: "Toggle minimap",
    category: "Editor",
    run: () => {
      const state = useAppStore.getState();
      state.updateSettings((current) => ({
        ...current,
        editor: { ...current.editor, minimap: !current.editor.minimap },
      }));
    },
  },
  {
    id: "view.outline",
    title: "Toggle outline panel",
    category: "View",
    // Not Mod+Shift+U: CodeMirror binds that to redoSelection on macOS.
    shortcut: "Mod+Alt+O",
    run: () => {
      const state = useAppStore.getState();
      const enabling = !state.settings.editor.showOutline;
      if (!state.sidebarVisible) state.toggleSidebar();
      if (enabling) state.setSidebarView("outline");
      state.updateSettings((current) => ({
        ...current,
        editor: { ...current.editor, showOutline: enabling },
      }));
    },
  },
  {
    id: "theme.toggle",
    title: "Toggle dark / light theme",
    category: "Theme",
    run: () => {
      const state = useAppStore.getState();
      state.updateSettings((current) => ({
        ...current,
        theme: current.theme === "dark" ? "light" : "dark",
      }));
    },
  },
  {
    id: "theme.dark",
    title: "Use dark theme",
    category: "Theme",
    run: () =>
      useAppStore.getState().updateSettings((current) => ({ ...current, theme: "dark" })),
  },
  {
    id: "theme.light",
    title: "Use light theme",
    category: "Theme",
    run: () =>
      useAppStore.getState().updateSettings((current) => ({ ...current, theme: "light" })),
  },
  {
    id: "terminal.clear",
    title: "Clear terminal",
    category: "Terminal",
    run: () => useAppStore.getState().clearTerminal(),
  },
  {
    id: "terminal.help",
    title: "Terminal: show allowed commands",
    category: "Terminal",
    run: () => {
      const state = useAppStore.getState();
      state.showPanel("terminal");
      void state.runTerminal("help");
    },
  },
  {
    id: "git.status",
    title: "Git: run status",
    category: "Git",
    when: hasProject,
    run: () => {
      const state = useAppStore.getState();
      state.showPanel("terminal");
      void state.runTerminal("git status");
    },
  },
  {
    id: "git.log",
    title: "Git: show recent commits",
    category: "Git",
    when: hasProject,
    run: () => {
      const state = useAppStore.getState();
      state.showPanel("terminal");
      void state.runTerminal("git log --oneline -20");
    },
  },
  {
    id: "git.branch",
    title: "Git: list branches",
    category: "Git",
    when: hasProject,
    run: () => {
      const state = useAppStore.getState();
      state.showPanel("terminal");
      void state.runTerminal("git branch");
    },
  },
];

const byId = new Map(COMMANDS.map((command) => [command.id, command]));

export function getCommand(id: string): AppCommand | undefined {
  return byId.get(id);
}

export interface ShortcutBinding {
  spec: string;
  commandId: string;
}

/** Global accelerators. Commands may also carry a shortcut for display. */
export const SHORTCUTS: ShortcutBinding[] = COMMANDS.filter(
  (command): command is AppCommand & { shortcut: string } => Boolean(command.shortcut),
).map((command) => ({ spec: command.shortcut, commandId: command.id }));
