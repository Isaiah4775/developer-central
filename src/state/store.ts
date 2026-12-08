import { create } from "zustand";
import * as backend from "@/services/backend";
import { defaultProviders } from "@/lib/ai/providers";
import { detectLanguage } from "@/lib/languages";
import { loadSession } from "@/lib/session";
import { applyOpenedTab } from "@/lib/editorTabs";
import { applyDocumentText, clearEditorMemory, editorStateCache } from "@/editor/bridge";
import { confirmDialog, promptDialog } from "@/state/dialogs";
import type {
  AccentName,
  AppInfo,
  CommandOutput,
  EditorTab,
  FileEntry,
  GitInfo,
  OutputLine,
  PanelView,
  ProjectInfo,
  Settings,
  TerminalLine,
  TextFile,
  ThemeName,
  ToastMessage,
} from "@/types";

const THEME_KEY = "dcc.theme";
const ACCENT_KEY = "dcc.accent";
const LAYOUT_KEY = "dcc.layout";

let sequence = 0;
const nextId = (prefix: string): string => {
  sequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${sequence.toString(36)}`;
};

const timeLabel = (): string =>
  new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function tabFromFile(file: TextFile): EditorTab {
  return {
    id: file.path,
    path: file.path,
    title: file.path.split("/").pop() ?? file.path,
    language: detectLanguage(file.path, file.content),
    content: file.content,
    savedContent: file.content,
    modified: file.modified,
    reloadToken: 0,
    cursorLine: 1,
    cursorColumn: 1,
  };
}

export const DEFAULT_SETTINGS: Settings = {
  theme: "dark",
  accent: "indigo",
  confirmDestructive: true,
  editor: {
    fontSize: 13,
    tabSize: 2,
    wordWrap: false,
    autosave: false,
    vimMode: false,
    minimap: true,
    formatOnSave: false,
    showOutline: true,
  },
  terminal: { fontSize: 12, shell: "zsh" },
  ai: {
    enabled: false,
    activeProvider: "openai",
    systemPrompt: "",
    providers: defaultProviders(),
    agent: { maxSteps: 12, allowCommands: true },
    allowEdits: true,
    apiKey: "",
  },
  recentProjects: [],
  integrations: { jiraBaseUrl: "" },
  remoteProfiles: [],
  disabledPlugins: [],
  ghosttyMirrorUrl: "",
};

export function applyTheme(theme: ThemeName, accent: AccentName): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.accent = accent;
  root.style.colorScheme = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
    localStorage.setItem(ACCENT_KEY, accent);
  } catch {
    /* storage can be unavailable; the app still works */
  }
}

const ACCENT_NAMES: AccentName[] = ["indigo", "emerald", "amber", "sky", "rose"];

export function isAccentName(value: string | null): value is AccentName {
  return value !== null && (ACCENT_NAMES as string[]).includes(value);
}

/** Apply the saved theme before React's first paint, avoiding a dark flash. */
export function applyStoredTheme(): void {
  try {
    const theme = localStorage.getItem(THEME_KEY);
    const accent = localStorage.getItem(ACCENT_KEY);
    applyTheme(
      theme === "light" ? "light" : "dark",
      isAccentName(accent) ? accent : "indigo",
    );
  } catch {
    /* storage unavailable: index.html's default theme stands */
  }
}

interface LayoutState {
  sidebarWidth: number;
  panelHeight: number;
  sidebarVisible: boolean;
  panelVisible: boolean;
  aiWidth: number;
  aiVisible: boolean;
}

const FALLBACK_LAYOUT: LayoutState = {
  sidebarWidth: 272,
  panelHeight: 240,
  sidebarVisible: true,
  panelVisible: true,
  aiWidth: 380,
  aiVisible: false,
};

function readLayout(): LayoutState {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return FALLBACK_LAYOUT;
    return { ...FALLBACK_LAYOUT, ...(JSON.parse(raw) as Partial<LayoutState>) };
  } catch {
    return FALLBACK_LAYOUT;
  }
}

function persistLayout(layout: LayoutState): void {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    /* non-fatal */
  }
}

const initialState = readLayout();

export interface AppStore {
  ready: boolean;
  runtime: "desktop" | "browser";
  bootError: string | null;
  busy: string | null;
  info: AppInfo | null;

  project: ProjectInfo | null;
  git: GitInfo | null;
  entries: Record<string, FileEntry[]>;
  expanded: Record<string, boolean>;

  tabs: EditorTab[];
  activeTabId: string | null;

  sidebarVisible: boolean;
  sidebarWidth: number;
  panelView: PanelView;
  panelVisible: boolean;
  panelHeight: number;

  aiVisible: boolean;
  chatFullscreen: boolean;
  aiWidth: number;

  settings: Settings;
  settingsOpen: boolean;

  paletteOpen: boolean;
  paletteMode: "commands" | "files" | "symbols";
  /** Sidebar tab: project tree or the active file's symbol outline. */
  sidebarView: "explorer" | "outline";
  setSidebarView: (view: "explorer" | "outline") => void;

  terminalLines: TerminalLine[];
  terminalHistory: string[];
  terminalCwd: string;
  terminalRunning: boolean;
  /** Bumped when the terminal becomes visible so its input can take focus. */
  terminalFocusToken: number;

  output: OutputLine[];
  toasts: ToastMessage[];

  bootstrap: () => Promise<void>;
  openProject: (path?: string) => Promise<void>;
  restoreSession: (projectPath: string) => Promise<void>;
  closeProject: () => Promise<void>;
  refreshTree: (path?: string) => Promise<void>;
  refreshGit: () => Promise<void>;
  toggleDirectory: (path: string) => Promise<void>;
  openFile: (path: string) => Promise<void>;
  /** Open a file and place the cursor on a 1-based line/column. */
  openFileAt: (path: string, line: number, column?: number) => Promise<void>;
  /** Filled by openFileAt; the editor consumes it once. */
  revealRequest: { path: string; line: number; column: number; nonce: number } | null;
  clearRevealRequest: () => void;
  createFile: (parent: string | null, name: string) => Promise<void>;
  createDirectory: (parent: string | null, name: string) => Promise<void>;
  renamePath: (path: string) => Promise<void>;
  deletePath: (path: string) => Promise<void>;

  setActiveTab: (id: string) => void;
  closeTab: (id: string) => Promise<void>;
  closeOtherTabs: (id: string) => Promise<void>;
  updateTabContent: (id: string, content: string) => void;
  setCursor: (id: string, line: number, column: number) => void;
  saveTab: (id?: string) => Promise<void>;
  reloadTab: (id?: string) => Promise<void>;
  saveAll: () => Promise<void>;
  /**
   * Format the active (or given) file with the project's formatter. `announce`
   * is false for format-on-save, which must not toast on every autosave.
   */
  formatTab: (id?: string, options?: { announce?: boolean }) => Promise<boolean>;

  updateSettings: (mutate: (current: Settings) => Settings) => void;
  setSettingsOpen: (open: boolean) => void;

  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setAiOpen: (open: boolean) => void;
  toggleAi: () => void;
  setAiWidth: (width: number) => void;
  setChatFullscreen: (open: boolean) => void;
  toggleChatFullscreen: () => void;
  showPanel: (view: PanelView) => void;
  togglePanel: () => void;
  setPanelHeight: (height: number) => void;

  openPalette: (mode?: "commands" | "files" | "symbols") => void;
  closePalette: () => void;

  runTerminal: (
    command: string,
    options?: { approved?: boolean },
  ) => Promise<CommandOutput | null>;
  writeTerminalInput: (input: string) => Promise<void>;
  terminateTerminal: () => Promise<void>;
  clearTerminal: () => void;
  setTerminalCwd: (path: string) => void;

  pushOutput: (level: OutputLine["level"], message: string) => void;
  clearOutput: () => void;
  toast: (kind: ToastMessage["kind"], message: string) => void;
  dismissToast: (id: string) => void;
  setBusy: (label: string | null) => void;
}

let settingsTimer: ReturnType<typeof setTimeout> | null = null;
let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

export const useAppStore = create<AppStore>((set, get) => ({
  chatFullscreen: false,
  ready: false,
  runtime: backend.isDesktop ? "desktop" : "browser",
  bootError: null,
  busy: null,
  info: null,

  project: null,
  git: null,
  entries: {},
  expanded: { "": true },

  tabs: [],
  activeTabId: null,

  sidebarVisible: initialState.sidebarVisible,
  sidebarWidth: initialState.sidebarWidth,
  panelView: "terminal",
  panelVisible: initialState.panelVisible,
  panelHeight: initialState.panelHeight,

  aiVisible: initialState.aiVisible,
  aiWidth: initialState.aiWidth,

  settings: { ...DEFAULT_SETTINGS },
  settingsOpen: false,

  paletteOpen: false,
  paletteMode: "commands",
  sidebarView: "explorer",
  revealRequest: null,

  terminalLines: [
    {
      id: nextId("line"),
      kind: "notice",
      text: "Developer Central terminal — real shell ready.",
    },
    {
      id: nextId("line"),
      kind: "notice",
      text: "Supports pipes, redirects, globs, environment variables, scripts and normal system commands. Type `help` for details.",
    },
  ],
  terminalHistory: [],
  terminalCwd: "",
  terminalRunning: false,
  terminalFocusToken: 0,

  output: [],
  toasts: [],

  async bootstrap() {
    let storedTheme: ThemeName = "dark";
    let storedAccent: AccentName = "indigo";
    try {
      const theme = localStorage.getItem(THEME_KEY);
      const accent = localStorage.getItem(ACCENT_KEY);
      if (theme === "light" || theme === "dark") storedTheme = theme;
      if (isAccentName(accent)) storedAccent = accent;
    } catch {
      /* fall back to defaults */
    }
    applyTheme(storedTheme, storedAccent);

    if (!backend.isDesktop) {
      set({
        ready: true,
        runtime: "browser",
        settings: { ...DEFAULT_SETTINGS, theme: storedTheme, accent: storedAccent },
      });
      get().pushOutput(
        "warn",
        "Running without the desktop bridge. Launch `npm run tauri dev` for real project access.",
      );
      return;
    }

    try {
      const [settings, info, recent] = await Promise.all([
        backend.loadSettings(),
        backend.appInfo(),
        backend.recentProjects(),
      ]);
      const merged: Settings = {
        ...DEFAULT_SETTINGS,
        ...settings,
        editor: { ...DEFAULT_SETTINGS.editor, ...settings.editor },
        terminal: { ...DEFAULT_SETTINGS.terminal, ...settings.terminal },
        ai: {
          ...DEFAULT_SETTINGS.ai,
          ...settings.ai,
          // Settings written before the provider list existed have none; keep the
          // shipped catalogue rather than leaving the picker empty.
          providers: settings.ai.providers.length
            ? settings.ai.providers
            : DEFAULT_SETTINGS.ai.providers,
          agent: {
            ...DEFAULT_SETTINGS.ai.agent,
            ...(settings.ai.agent ?? {}),
          },
        },
        integrations: { ...DEFAULT_SETTINGS.integrations, ...settings.integrations },
        remoteProfiles: settings.remoteProfiles ?? [],
        recentProjects: recent,
      };
      applyTheme(merged.theme, merged.accent);
      set({ settings: merged, info, ready: true, runtime: "desktop" });
      get().pushOutput("info", `Developer Central ${info.version} ready on ${info.os}/${info.arch}`);

      const project = await backend.currentProject();
      if (project) {
        await get().openProject(project.path);
      } else if (recent.length > 0) {
        get().pushOutput("info", `${recent.length} recent project(s) available from the welcome screen.`);
      }
    } catch (error) {
      const message = backend.errorMessage(error);
      set({ ready: true, bootError: message, runtime: "desktop" });
      get().toast("error", message);
      get().pushOutput("error", `Startup failed: ${message}`);
    }
  },

  async openProject(path) {
    if (!backend.isDesktop) {
      get().toast("error", "Open a project from the desktop app, not a browser tab.");
      return;
    }
    let target = path;
    if (!target) {
      try {
        target = (await backend.pickProjectDirectory()) ?? undefined;
      } catch (error) {
        get().toast("error", backend.errorMessage(error));
        return;
      }
    }
    if (!target) return;

    set({ busy: "Opening project…" });
    try {
      const project = await backend.openProject(target);
      clearEditorMemory();
      set({
        project,
        tabs: [],
        activeTabId: null,
        entries: {},
        expanded: { "": true },
        git: null,
        terminalCwd: "",
      });
      await get().refreshTree("");
      const git = await backend.gitStatus().catch(() => null);
      const recent = await backend.recentProjects().catch(() => []);
      set((state) => ({
        git,
        settings: { ...state.settings, recentProjects: recent },
      }));
      get().pushOutput("info", `Opened project ${project.path}`);
      get().toast("success", `Opened ${project.name}`);
      await get().restoreSession(project.path);
      // With no file open the chat owns the workspace; opening a file docks it.
      if (get().tabs.length === 0) get().setChatFullscreen(true);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
      get().pushOutput("error", `Could not open project: ${backend.errorMessage(error)}`);
    } finally {
      set({ busy: null });
    }
  },

  async restoreSession(projectPath) {
    const session = loadSession();
    if (!session || session.projectPath !== projectPath) return;

    let restored = 0;
    for (const path of session.openPaths) {
      if (get().tabs.some((tab) => tab.path === path)) continue;
      try {
        const file = await backend.readTextFile(path);
        const tab = tabFromFile(file);
        set((state) => ({ tabs: [...state.tabs, tab] }));
        restored += 1;
      } catch {
        // The file was deleted or renamed while the app was closed.
      }
    }

    if (session.activePath) {
      const match = get().tabs.find((tab) => tab.path === session.activePath);
      if (match) set({ activeTabId: match.id });
    }
    if (restored > 0) {
      get().pushOutput("info", `Restored ${restored} tab(s) from the last session`);
    }
  },

  async closeProject() {
    const hasDirty = get().tabs.some((tab) => tab.content !== tab.savedContent);
    if (hasDirty && get().settings.confirmDestructive) {
      const ok = await confirmDialog({
        title: "Close project?",
        message: "Some files have unsaved changes. They will be discarded.",
        confirmLabel: "Close project",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await backend.closeProject();
    } catch {
      /* the backend clears its own root; nothing to recover */
    }
    editorStateCache.clear();
    set({
      project: null,
      git: null,
      entries: {},
      expanded: { "": true },
      tabs: [],
      activeTabId: null,
      terminalCwd: "",
    });
    get().pushOutput("info", "Project closed");
  },

  async refreshTree(path = "") {
    if (!get().project) return;
    try {
      const entries = await backend.listDirectory(path || undefined);
      set((state) => ({ entries: { ...state.entries, [path]: entries } }));
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  async refreshGit() {
    if (!get().project) {
      set({ git: null });
      return;
    }
    try {
      const git = await backend.gitStatus();
      set({ git });
    } catch {
      set({ git: null });
    }
  },


  async toggleDirectory(path) {
    const expanded = { ...get().expanded };
    if (expanded[path]) {
      delete expanded[path];
      set({ expanded });
      return;
    }
    expanded[path] = true;
    set({ expanded });
    if (!get().entries[path]) {
      await get().refreshTree(path);
    }
  },

  async openFile(path) {
    const existing = get().tabs.find((tab) => tab.path === path);
    if (existing) {
      // A full-area chat only owns the workspace while nothing is open.
      set({ activeTabId: existing.id, chatFullscreen: false });
      return;
    }
    try {
      const file = await backend.readTextFile(path);
      const tab = tabFromFile(file);
      set((state) => {
        const result = applyOpenedTab(state.tabs, state.activeTabId, tab);
        if (result.replacedId) editorStateCache.delete(result.replacedId);
        return {
          tabs: result.tabs,
          activeTabId: result.activeTabId,
          chatFullscreen: false,
        };
      });
      get().pushOutput("info", `Opened ${tab.path}`);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  async openFileAt(path, line, column) {
    await get().openFile(path);
    const tab = get().tabs.find((item) => item.path === path);
    if (!tab) return;
    set({
      revealRequest: {
        path,
        line: Math.max(1, line),
        column: Math.max(1, column ?? 1),
        nonce: (get().revealRequest?.nonce ?? 0) + 1,
      },
    });
  },

  clearRevealRequest() {
    set({ revealRequest: null });
  },

  setSidebarView(view) {
    set({ sidebarView: view });
  },

  async createFile(parent, name) {
    try {
      const entry = await backend.createFile(parent, name);
      const parentPath = parent ?? "";
      set((state) => ({ expanded: { ...state.expanded, [parentPath]: true } }));
      await get().refreshTree(parentPath);
      await get().openFile(entry.path);
      get().pushOutput("info", `Created ${entry.path}`);
      get().toast("success", `Created ${entry.name}`);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  async createDirectory(parent, name) {
    try {
      const entry = await backend.createDirectory(parent, name);
      const parentPath = parent ?? "";
      set((state) => ({ expanded: { ...state.expanded, [parentPath]: true } }));
      await get().refreshTree(parentPath);
      get().pushOutput("info", `Created folder ${entry.path}`);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  async renamePath(path) {
    const currentName = path.split("/").pop() ?? path;
    const nextName = await promptDialog({
      title: "Rename",
      message: path,
      label: "New name",
      initial: currentName,
      confirmLabel: "Rename",
    });
    if (!nextName || nextName === currentName) return;

    try {
      const entry = await backend.renameEntry(path, nextName);
      const parentPath = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      await get().refreshTree(parentPath);
      set((state) => ({
        entries: withoutSubtree(state.entries, path),
        expanded: withoutSubtree(state.expanded, path),
        tabs: state.tabs.map((tab) => {
          if (tab.path === path) {
            return { ...tab, path: entry.path, title: entry.name };
          }
          if (tab.path.startsWith(`${path}/`)) {
            return { ...tab, path: entry.path + tab.path.slice(path.length) };
          }
          return tab;
        }),
      }));
      get().pushOutput("info", `Renamed ${path} to ${entry.path}`);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  async deletePath(path) {
    if (get().settings.confirmDestructive) {
      const ok = await confirmDialog({
        title: "Delete permanently?",
        message: `“${path}” will be deleted from disk. This cannot be undone.`,
        confirmLabel: "Delete",
        danger: true,
      });
      if (!ok) return;
    }

    try {
      await backend.deleteEntry(path);
      const parentPath = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
      await get().refreshTree(parentPath);
      set((state) => {
        const removed = state.tabs.filter((tab) => isUnder(tab.path, path));
        removed.forEach((tab) => editorStateCache.delete(tab.id));
        const tabs = state.tabs.filter((tab) => !isUnder(tab.path, path));
        const removedActive = removed.some((tab) => tab.id === state.activeTabId);
        return {
          tabs,
          activeTabId: removedActive ? tabs[tabs.length - 1]?.id ?? null : state.activeTabId,
          entries: withoutSubtree(state.entries, path),
          expanded: withoutSubtree(state.expanded, path),
        };
      });
      get().pushOutput("info", `Deleted ${path}`);
      get().toast("success", "Deleted");
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  setActiveTab(id) {
    set({ activeTabId: id });
  },

  async closeTab(id) {
    const state = get();
    const index = state.tabs.findIndex((tab) => tab.id === id);
    if (index === -1) return;
    const tab = state.tabs[index];
    const dirty = tab.content !== tab.savedContent;

    if (dirty && state.settings.confirmDestructive && !state.settings.editor.autosave) {
      const ok = await confirmDialog({
        title: `Close “${tab.title}”?`,
        message: "This file has unsaved changes. Closing the tab discards them.",
        confirmLabel: "Discard and close",
        danger: true,
      });
      if (!ok) return;
    }

    editorStateCache.delete(id);
    const remaining = get().tabs.filter((item) => item.id !== id);
    set({
      tabs: remaining,
      activeTabId:
        get().activeTabId === id
          ? remaining[Math.min(index, remaining.length - 1)]?.id ?? null
          : get().activeTabId,
    });
  },

  async closeOtherTabs(id) {
    const state = get();
    const dirty = state.tabs.filter(
      (tab) => tab.id !== id && tab.content !== tab.savedContent,
    );
    if (dirty.length > 0 && state.settings.confirmDestructive) {
      const ok = await confirmDialog({
        title: "Close other tabs?",
        message: `${dirty.length} unsaved file(s) will be discarded.`,
        confirmLabel: "Discard and close",
        danger: true,
      });
      if (!ok) return;
    }
    state.tabs.forEach((tab) => {
      if (tab.id !== id) editorStateCache.delete(tab.id);
    });
    set({
      tabs: state.tabs.filter((tab) => tab.id === id),
      activeTabId: id,
    });
  },

  updateTabContent(id, content) {
    set((state) => ({
      tabs: state.tabs.map((tab) => (tab.id === id ? { ...tab, content } : tab)),
    }));

    if (get().settings.editor.autosave) {
      if (autosaveTimer) clearTimeout(autosaveTimer);
      autosaveTimer = setTimeout(() => {
        void get().saveTab(id);
      }, 800);
    }
  },

  setCursor(id, line, column) {
    const tab = get().tabs.find((item) => item.id === id);
    if (!tab || (tab.cursorLine === line && tab.cursorColumn === column)) return;
    set((state) => ({
      tabs: state.tabs.map((item) =>
        item.id === id ? { ...item, cursorLine: line, cursorColumn: column } : item,
      ),
    }));
  },

  async formatTab(id, options) {
    const announce = options?.announce ?? true;
    const target = id ?? get().activeTabId;
    if (!target) return false;
    const tab = get().tabs.find((item) => item.id === target);
    if (!tab) return false;
    if (!backend.isDesktop) {
      if (announce) get().toast("error", "Formatting needs the desktop app");
      return false;
    }

    try {
      const formatted = await backend.formatFile(tab.path, tab.content, tab.language);
      if (!formatted || formatted === tab.content) {
        if (announce) get().toast("info", "Already formatted");
        return true;
      }
      if (tab.id === get().activeTabId && applyDocumentText(formatted)) {
        // The editor dispatch flows back through updateTabContent.
        if (announce) get().pushOutput("info", `Formatted ${tab.path}`);
        return true;
      }
      // Not the visible tab: swap the buffer and let the editor rebuild it.
      set((state) => ({
        tabs: state.tabs.map((item) =>
          item.id === tab.id
            ? { ...item, content: formatted, reloadToken: item.reloadToken + 1 }
            : item,
        ),
      }));
      if (announce) get().pushOutput("info", `Formatted ${tab.path}`);
      return true;
    } catch (error) {
      const message = backend.errorMessage(error);
      // Format-on-save runs on every save; one Output line, not a toast storm.
      if (announce) get().toast("error", message);
      else get().pushOutput("warn", `Format on save skipped: ${message}`);
      return false;
    }
  },

  async saveTab(id) {
    const target = id ?? get().activeTabId;
    if (!target) return;
    let tab = get().tabs.find((item) => item.id === target);
    if (!tab) return;

    // Format on save runs before the write so the file on disk is formatted.
    if (get().settings.editor.formatOnSave && tab.content !== tab.savedContent) {
      await get().formatTab(tab.id, { announce: false });
      tab = get().tabs.find((item) => item.id === target) ?? tab;
    }

    if (tab.content === tab.savedContent) {
      get().toast("info", `${tab.title} is already saved`);
      return;
    }

    try {
      let outcome = await backend.writeTextFile(
        tab.path,
        tab.content,
        tab.modified || null,
      );

      if (outcome.status === "conflict") {
        const overwrite = await confirmDialog({
          title: "File changed on disk",
          message: `${tab.path} was modified outside the app. Overwrite it with your version?`,
          confirmLabel: "Overwrite",
          danger: true,
        });
        if (!overwrite) {
          get().toast("info", "Save cancelled — reload the file to get the disk version");
          return;
        }
        outcome = await backend.writeTextFile(tab.path, tab.content, null);
      }

      if (outcome.status !== "written") return;
      const written = outcome;
      set((state) => ({
        tabs: state.tabs.map((item) =>
          item.id === target
            ? {
                ...item,
                savedContent: item.content,
                title: written.entry.name,
                path: written.entry.path,
                modified: written.modified,
              }
            : item,
        ),
      }));
      get().pushOutput("info", `Saved ${written.entry.path}`);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
      get().pushOutput("error", `Save failed for ${tab.path}: ${backend.errorMessage(error)}`);
    }
  },

  async reloadTab(id) {
    const target = id ?? get().activeTabId;
    if (!target) return;
    const tab = get().tabs.find((item) => item.id === target);
    if (!tab) return;

    try {
      const file = await backend.readTextFile(tab.path);
      editorStateCache.delete(tab.id);
      set((state) => ({
        tabs: state.tabs.map((item) =>
          item.id === tab.id
            ? {
                ...item,
                content: file.content,
                savedContent: file.content,
                language: detectLanguage(file.path, file.content),
                modified: file.modified,
                reloadToken: item.reloadToken + 1,
              }
            : item,
        ),
      }));
      get().pushOutput("info", `Reloaded ${file.path} from disk`);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  async saveAll() {
    const dirty = get().tabs.filter((tab) => tab.content !== tab.savedContent);
    if (dirty.length === 0) {
      get().toast("info", "No unsaved changes");
      return;
    }
    for (const tab of dirty) {
      await get().saveTab(tab.id);
    }
    get().toast("success", `Saved ${dirty.length} file(s)`);
  },

  updateSettings(mutate) {
    const next = mutate(get().settings);
    applyTheme(next.theme, next.accent);
    set({ settings: next });

    if (!backend.isDesktop) return;
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => {
      void backend
        .saveSettings(get().settings)
        .then((saved) => {
          set((state) => ({
            settings: { ...saved, recentProjects: state.settings.recentProjects },
          }));
        })
        .catch((error: unknown) => {
          get().toast("error", `Could not save settings: ${backend.errorMessage(error)}`);
        });
    }, 450);
  },

  setSettingsOpen(open) {
    set({ settingsOpen: open });
  },

  toggleSidebar() {
    const sidebarVisible = !get().sidebarVisible;
    set({ sidebarVisible });
    persistLayout({ ...pickLayout(get()), sidebarVisible });
  },

  setSidebarWidth(width) {
    const clamped = Math.min(480, Math.max(200, Math.round(width)));
    set({ sidebarWidth: clamped });
    persistLayout({ ...pickLayout(get()), sidebarWidth: clamped });
  },

  setAiOpen(open) {
    // Taking the panel over the workspace means leaving the full-area chat behind.
    set(open ? { aiVisible: true, chatFullscreen: false } : { aiVisible: false });
    persistLayout({ ...pickLayout(get()), aiVisible: open });
  },

  toggleAi() {
    // The AI button opens the chat over the workspace; docking is a deliberate
    // second step from inside the chat.
    const open = !get().aiVisible;
    set(open ? { aiVisible: true, chatFullscreen: true } : { aiVisible: false, chatFullscreen: false });
    persistLayout({ ...pickLayout(get()), aiVisible: open });
  },

  setChatFullscreen(open) {
    // The full-area chat is the AI surface, so the header must show it as open.
    set(open ? { chatFullscreen: true, aiVisible: true } : { chatFullscreen: false });
  },

  toggleChatFullscreen() {
    set((state) => ({ chatFullscreen: !state.chatFullscreen }));
  },

  setAiWidth(width) {
    const clamped = Math.min(720, Math.max(320, Math.round(width)));
    set({ aiWidth: clamped });
    persistLayout({ ...pickLayout(get()), aiWidth: clamped });
  },

  showPanel(view) {
    set((state) => ({
      panelView: view,
      panelVisible: true,
      chatFullscreen: false,
      terminalFocusToken:
        view === "terminal" ? state.terminalFocusToken + 1 : state.terminalFocusToken,
    }));
    persistLayout({ ...pickLayout(get()), panelVisible: true });
  },

  togglePanel() {
    const panelVisible = !get().panelVisible;
    set((state) => ({
      panelVisible,
      chatFullscreen: false,
      terminalFocusToken:
        panelVisible && state.panelView === "terminal"
          ? state.terminalFocusToken + 1
          : state.terminalFocusToken,
    }));
    persistLayout({ ...pickLayout(get()), panelVisible });
  },

  setPanelHeight(height) {
    const clamped = Math.min(560, Math.max(120, Math.round(height)));
    set({ panelHeight: clamped });
    persistLayout({ ...pickLayout(get()), panelHeight: clamped });
  },

  openPalette(mode = "commands") {
    set({ paletteOpen: true, paletteMode: mode });
  },

  closePalette() {
    set({ paletteOpen: false });
  },

  async runTerminal(command, options) {
    const trimmed = command.trim();
    if (!trimmed) return null;

    set((state) => ({
      terminalHistory: [...state.terminalHistory, trimmed].slice(-100),
      terminalLines: [
        ...state.terminalLines,
        { id: nextId("line"), kind: "command", text: `${state.terminalCwd || "."} $ ${trimmed}` },
      ],
    }));

    const appendNotice = (text: string) => {
      set((state) => ({
        terminalLines: [
          ...state.terminalLines,
          { id: nextId("line"), kind: "notice", text },
        ],
      }));
    };

    if (trimmed === "clear") {
      get().clearTerminal();
      return null;
    }
    if (trimmed === "help") {
      set((state) => ({
        terminalLines: [
          ...state.terminalLines,
          {
            id: nextId("line"),
            kind: "notice",
            text: "This terminal runs commands through your configured shell. Supports `cd`, pipes, redirection, globbing, environment variables, scripts and system executables. Built-ins: help, clear.",
          },
        ],
      }));
      return null;
    }

    set({ terminalRunning: true });
    const attempt = (approved: boolean) =>
      backend.runCommand(trimmed, get().terminalCwd || undefined, {
        approved,
        shell: get().settings.terminal.shell,
      });

    try {
      let result: CommandOutput;
      try {
        result = await attempt(options?.approved ?? false);
      } catch (error) {
        const message = backend.errorMessage(error);
        if (!/needs your approval/i.test(message)) throw error;
        const approved = await confirmDialog({
          title: "Run this command?",
          message: `${trimmed}\n\nThis command can change or delete project files.`,
          confirmLabel: "Run command",
          danger: true,
        });
        if (!approved) {
          appendNotice("Command cancelled.");
          return null;
        }
        result = await attempt(true);
      }
      const lines: TerminalLine[] = [];
      if (result.stdout.trim()) {
        lines.push({
          id: nextId("line"),
          kind: "stdout",
          text: result.stdout.replace(/\s+$/, ""),
        });
      }
      if (result.stderr.trim()) {
        lines.push({
          id: nextId("line"),
          kind: "stderr",
          text: result.stderr.replace(/\s+$/, ""),
        });
      }
      if (result.cwd) {
        get().setTerminalCwd(
          result.cwd.startsWith(get().project?.path ?? "\u0000")
            ? result.cwd.slice((get().project?.path ?? "").length).replace(/^[/\\]/, "")
            : result.cwd,
        );
      }
      lines.push({
        id: nextId("line"),
        kind: "meta",
        text: `exit ${result.code} · ${result.durationMs} ms${result.timedOut ? " · timed out" : ""}`,
      });
      set((state) => ({ terminalLines: [...state.terminalLines, ...lines] }));
      get().pushOutput(
        result.code === 0 ? "info" : "warn",
        `$ ${trimmed} → exit ${result.code}`,
      );
      return result;
    } catch (error) {
      set((state) => ({
        terminalLines: [
          ...state.terminalLines,
          { id: nextId("line"), kind: "stderr", text: backend.errorMessage(error) },
        ],
      }));
      return null;
    } finally {
      set({ terminalRunning: false });
    }
  },

  async terminateTerminal() {
    try {
      await backend.terminateTerminal();
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  async writeTerminalInput(input) {
    try {
      await backend.writeTerminalInput(input);
    } catch (error) {
      get().toast("error", backend.errorMessage(error));
    }
  },

  clearTerminal() {
    set({ terminalLines: [] });
  },

  setTerminalCwd(path) {
    set({ terminalCwd: path });
  },

  pushOutput(level, message) {
    set((state) => ({
      output: [
        ...state.output,
        { id: nextId("out"), time: timeLabel(), level, message },
      ].slice(-300),
    }));
  },

  clearOutput() {
    set({ output: [] });
  },

  toast(kind, message) {
    const id = nextId("toast");
    set((state) => ({ toasts: [...state.toasts, { id, kind, message }].slice(-4) }));
    setTimeout(() => get().dismissToast(id), kind === "error" ? 6000 : 3200);
  },

  dismissToast(id) {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },

  setBusy(label) {
    set({ busy: label });
  },
}));

function pickLayout(state: AppStore): LayoutState {
  return {
    sidebarWidth: state.sidebarWidth,
    panelHeight: state.panelHeight,
    sidebarVisible: state.sidebarVisible,
    panelVisible: state.panelVisible,
    aiWidth: state.aiWidth,
    aiVisible: state.aiVisible,
  };
}

function isUnder(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Drop cached listings for a removed or renamed subtree. */
function withoutSubtree<T>(record: Record<string, T>, prefix: string): Record<string, T> {
  const next: Record<string, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (isUnder(key, prefix)) continue;
    next[key] = value;
  }
  return next;
}
