/** Shared shapes. Every interface here mirrors a struct in `src-tauri/src`. */

export type ThemeName = "dark" | "light";
export type AccentName = "indigo" | "emerald" | "amber" | "sky" | "rose";

export interface ProjectInfo {
  name: string;
  path: string;
}

export interface FileEntry {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
}

export interface SearchHit {
  name: string;
  path: string;
  dir: string;
}

/** One matching line from the agent's content search. */
export interface ContentHit {
  path: string;
  line: number;
  text: string;
}

export interface Problem {
  severity: "error" | "warning" | "info";
  code?: string | null;
  path: string | null;
  line: number | null;
  column: number | null;
  message: string;
  source: string;
}

export interface GitInfo {
  isRepo: boolean;
  branch: string | null;
  head: string | null;
}

/** One changed path with a human label for its porcelain code. */
export interface GitChange {
  path: string;
  status: string;
}

/** Working tree state for the Source control panel. */
export interface GitStatus {
  isRepo: boolean;
  branch: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  staged: GitChange[];
  unstaged: GitChange[];
  untracked: string[];
}

export interface GitBranches {
  current: string | null;
  local: string[];
}

export interface TextFile {
  path: string;
  content: string;
  bytes: number;
  lines: number;
  /** Disk modification time in ms, used to detect outside edits before saving. */
  modified: number;
}

/** Result of a save: the file was written, or disk changed underneath us. */
export type WriteOutcome =
  | { status: "written"; entry: FileEntry; modified: number }
  | { status: "conflict"; modified: number };

export interface CommandOutput {
  command: string;
  stdout: string;
  stderr: string;
  code: number;
  durationMs: number;
  timedOut: boolean;
  cwd?: string | null;
}

export interface TerminalCell {
  x: number;
  width: number;
  text: string;
  foreground: string;
  background: string;
  bold: boolean;
  faint: boolean;
  italic: boolean;
  underline: boolean;
  strikethrough: boolean;
  invisible: boolean;
}

export interface TerminalFrame {
  sessionId: string;
  rows: { cells: TerminalCell[] }[];
  cursorX: number;
  cursorY: number;
  cursorVisible: boolean;
  foreground: string;
  background: string;
}

export interface TerminalExit {
  sessionId: string;
  code: number | null;
}

export interface AppInfo {
  name: string;
  version: string;
  tauriVersion: string;
  os: string;
  arch: string;
  runtime: string;
}

export interface EditorSettings {
  fontSize: number;
  tabSize: number;
  wordWrap: boolean;
  autosave: boolean;
  vimMode: boolean;
  minimap: boolean;
  formatOnSave: boolean;
  /** Show the outline (symbols) panel toggle in the sidebar. */
  showOutline: boolean;
}

export interface TerminalSettings {
  fontSize: number;
  shell: string;
}

export type ProviderKind = "openai" | "anthropic" | "google";

/** A configured AI endpoint. The API key is never part of this shape. */
export interface AiProviderConfig {
  id: string;
  kind: ProviderKind;
  label: string;
  baseUrl: string;
  model: string;
  contextWindow: number;
  /** USD per million input tokens. */
  inputPrice: number;
  /** USD per million output tokens. */
  outputPrice: number;
  enabled: boolean;
  /** Sampling temperature sent with each request, 0–2. */
  temperature: number;
  /** Completion cap in tokens. */
  maxTokens: number;
}

/** Limits and permissions for the Stage 4 coding agent. */
export interface AgentSettings {
  /** Upper bound on model turns in one run. */
  maxSteps: number;
  /** Allow the agent to run commands at all (tests, builds, reads). */
  allowCommands: boolean;
}

export interface AiSettings {
  enabled: boolean;
  activeProvider: string;
  systemPrompt: string;
  providers: AiProviderConfig[];
  agent: AgentSettings;
  /** Let the assistant propose whole-file edits the user reviews before applying. */
  allowEdits: boolean;
  /** Legacy Stage 1 inline key; migrated to the OS keychain on first launch. */
  apiKey: string;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
}

export type ChatRole = "user" | "assistant";

export interface ContextAttachment {
  kind: "selection" | "file" | "project";
  label: string;
  path?: string;
  chars: number;
}

export interface ChatMessage {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: number;
  usage?: AiUsage;
  cost?: number;
  error?: string;
  stopped?: boolean;
  attachments?: ContextAttachment[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  providerId: string;
  model: string;
  messages: ChatMessage[];
}

export interface Settings {
  theme: ThemeName;
  accent: AccentName;
  /** Ask before deleting files or discarding unsaved changes. */
  confirmDestructive: boolean;
  editor: EditorSettings;
  terminal: TerminalSettings;
  ai: AiSettings;
  recentProjects: string[];
  integrations: { jiraBaseUrl: string };
  remoteProfiles: RemoteProfile[];
  disabledPlugins: string[];
  ghosttyMirrorUrl: string;
}

export interface RemoteProfile {
  id: string;
  name: string;
  host: string;
  user: string;
  port: number;
  path: string;
}

export interface EditorTab {
  /** Stable identity; survives renames so undo history is preserved. */
  id: string;
  path: string;
  title: string;
  language: string;
  content: string;
  savedContent: string;
  /** Disk mtime at the last read/write, for conflict detection. */
  modified: number;
  /** Bumped when the buffer is reloaded from disk so the editor can rebuild. */
  reloadToken: number;
  cursorLine: number;
  cursorColumn: number;
}

export type PanelView =
  | "terminal"
  | "problems"
  | "output"
  | "search"
  | "git"
  | "github"
  | "tools"
  | "integrations"
  | "dashboard";

/* ------------------------------ integrations ------------------------------ */

export type IntegrationKind = "figma" | "linear" | "jira" | "notion" | "slack";

export interface IntegrationStatus {
  connected: boolean;
  account: string;
}

export interface IntegrationItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  state: string;
}

/* -------------------------------- plugins --------------------------------- */

export interface PluginCommandDef {
  id: string;
  title: string;
  insert: string;
}

export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
  commands: PluginCommandDef[];
}

export interface PluginList {
  dir: string;
  plugins: PluginInfo[];
}

export interface ToastMessage {
  id: string;
  kind: "info" | "success" | "error";
  message: string;
}

export interface TerminalLine {
  id: string;
  kind: "command" | "stdout" | "stderr" | "meta" | "notice";
  text: string;
}

export interface OutputLine {
  id: string;
  time: string;
  level: "info" | "warn" | "error";
  message: string;
}

/** A pull request or issue read through the user's `gh` CLI. */
export interface GitHubItem {
  number: number;
  title: string;
  state: string;
  url: string;
  author: string;
  updatedAt: string;
}

export interface GitHubStatus {
  installed: boolean;
  authenticated: boolean;
  message: string;
}

export interface EditorInfo {
  id: string;
  name: string;
  command: string;
  available: boolean;
}

export interface DockerContainer {
  id: string;
  name: string;
  image: string;
  state: string;
  status: string;
}

export interface DockerStatus {
  installed: boolean;
  running: boolean;
  message: string;
}

export interface Toolchain {
  id: string;
  name: string;
  version: string | null;
}

export interface EnvironmentReport {
  projectTypes: string[];
  toolchains: Toolchain[];
}
