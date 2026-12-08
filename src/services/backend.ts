/**
 * Single boundary between the UI and the Rust backend.
 * Nothing else in the frontend calls `invoke` directly, so commands and their
 * argument names live in exactly one place.
 */
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import type {
  AppInfo,
  CommandOutput,
  ContentHit,
  FileEntry,
  GitBranches,
  DockerContainer,
  DockerStatus,
  EditorInfo,
  EnvironmentReport,
  GitHubItem,
  GitHubStatus,
  IntegrationItem,
  IntegrationStatus,
  PluginList,
  GitInfo,
  GitStatus,
  ProjectInfo,
  RemoteProfile,
  Problem,
  SearchHit,
  Settings,
  TextFile,
  TerminalExit,
  TerminalFrame,
  WriteOutcome,
} from "@/types";

const DESKTOP_MISSING =
  "The desktop bridge is unavailable in a browser tab. Launch the app with `npm run tauri dev`.";

export const isDesktop =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function assertDesktop(): void {
  if (!isDesktop) {
    throw new Error(DESKTOP_MISSING);
  }
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

/* ------------------------------- project -------------------------------- */

export async function pickProjectDirectory(): Promise<string | null> {
  assertDesktop();
  const selected = await open({
    directory: true,
    multiple: false,
    title: "Open a project folder",
  });
  if (typeof selected === "string") return selected;
  return null;
}

export async function openProject(path: string): Promise<ProjectInfo> {
  assertDesktop();
  return invoke<ProjectInfo>("open_project", { path });
}

export async function currentProject(): Promise<ProjectInfo | null> {
  assertDesktop();
  return invoke<ProjectInfo | null>("current_project");
}

export async function closeProject(): Promise<void> {
  assertDesktop();
  return invoke<void>("close_project");
}

export async function connectRemote(profile: RemoteProfile): Promise<ProjectInfo> {
  assertDesktop();
  return invoke<ProjectInfo>("remote_connect", { profile });
}

export async function disconnectRemote(): Promise<void> {
  assertDesktop();
  return invoke<void>("remote_disconnect");
}

export async function remoteConnected(): Promise<boolean> {
  assertDesktop();
  return invoke<boolean>("remote_connected");
}

export async function listDirectory(path?: string): Promise<FileEntry[]> {
  assertDesktop();
  return invoke<FileEntry[]>("list_directory", { path: path ?? null });
}

export async function searchFiles(query: string): Promise<SearchHit[]> {
  assertDesktop();
  return invoke<SearchHit[]>("search_files", { query });
}

/** Content search used by the agent: path, line number and matching text. */
export async function searchProject(query: string): Promise<ContentHit[]> {
  assertDesktop();
  return invoke<ContentHit[]>("search_project", { query });
}

export async function diagnoseProject(): Promise<Problem[]> {
  assertDesktop();
  return invoke<Problem[]>("diagnose_project");
}

/** Format buffer contents with the file's external formatter (prettier, rustfmt, …). */
export async function formatFile(path: string, content: string, language: string): Promise<string> {
  assertDesktop();
  return invoke<string>("format_file", { path, content, language });
}

/** Bounded text snapshot of the project, used for "attach whole project" context. */
export async function projectSnapshot(): Promise<{ path: string; content: string }[]> {
  assertDesktop();
  return invoke<{ path: string; content: string }[]>("project_snapshot");
}

export async function gitStatus(): Promise<GitInfo> {
  assertDesktop();
  return invoke<GitInfo>("git_status");
}

/* ------------------------------- source control -------------------------- */

export async function gitStatusFull(): Promise<GitStatus> {
  assertDesktop();
  return invoke<GitStatus>("git_status_full");
}

export async function gitBranches(): Promise<GitBranches> {
  assertDesktop();
  return invoke<GitBranches>("git_branches");
}

/** Unified diff for one path, from the index when `staged` is true. */
export async function gitDiff(path: string, staged: boolean): Promise<string> {
  assertDesktop();
  return invoke<string>("git_file_diff", { path, staged });
}

export async function gitStage(paths: string[]): Promise<string> {
  assertDesktop();
  return invoke<string>("git_stage", { paths });
}

export async function gitUnstage(paths: string[]): Promise<string> {
  assertDesktop();
  return invoke<string>("git_unstage", { paths });
}

export async function gitDiscard(paths: string[], untracked: boolean): Promise<string> {
  assertDesktop();
  return invoke<string>("git_discard", { paths, untracked });
}

export async function gitCommit(message: string): Promise<string> {
  assertDesktop();
  return invoke<string>("git_commit", { message });
}

export async function gitPush(): Promise<string> {
  assertDesktop();
  return invoke<string>("git_push");
}

export async function gitPull(): Promise<string> {
  assertDesktop();
  return invoke<string>("git_pull");
}

export async function gitCheckout(branch: string): Promise<string> {
  assertDesktop();
  return invoke<string>("git_checkout", { branch });
}

export async function gitFetch(): Promise<string> {
  assertDesktop();
  return invoke<string>("git_fetch");
}

export async function gitMerge(branch: string): Promise<string> {
  assertDesktop();
  return invoke<string>("git_merge", { branch });
}

export async function gitRebase(onto: string): Promise<string> {
  assertDesktop();
  return invoke<string>("git_rebase", { onto });
}

export async function gitAbortOperation(): Promise<string> {
  assertDesktop();
  return invoke<string>("git_abort_operation");
}

export async function gitConflicts(): Promise<string[]> {
  assertDesktop();
  return invoke<string[]>("git_conflicts");
}

export async function gitDeleteBranch(branch: string, force: boolean): Promise<string> {
  assertDesktop();
  return invoke<string>("git_delete_branch", { branch, force });
}

export async function gitStashList(): Promise<string[]> {
  assertDesktop();
  return invoke<string[]>("git_stash_list");
}

export async function gitStashPush(message: string): Promise<string> {
  assertDesktop();
  return invoke<string>("git_stash_push", { message });
}

export async function gitStashAction(action: "apply" | "pop" | "drop", index: number): Promise<string> {
  assertDesktop();
  return invoke<string>("git_stash_action", { action, index });
}

export async function githubStatus(): Promise<GitHubStatus> {
  assertDesktop();
  return invoke<GitHubStatus>("github_status");
}

export async function githubPullRequests(): Promise<GitHubItem[]> {
  assertDesktop();
  return invoke<GitHubItem[]>("github_pull_requests");
}

export async function githubIssues(): Promise<GitHubItem[]> {
  assertDesktop();
  return invoke<GitHubItem[]>("github_issues");
}

export async function githubCreateIssue(title: string, body: string): Promise<string> {
  assertDesktop();
  return invoke<string>("github_create_issue", { title, body });
}

export async function githubCreatePullRequest(
  title: string,
  body: string,
  base?: string,
): Promise<string> {
  assertDesktop();
  return invoke<string>("github_create_pull_request", {
    title,
    body,
    base: base ?? null,
  });
}

export async function githubCommentIssue(number: number, body: string): Promise<string> {
  assertDesktop();
  return invoke<string>("github_comment_issue", { number, body });
}

export async function githubCommentPullRequest(number: number, body: string): Promise<string> {
  assertDesktop();
  return invoke<string>("github_comment_pull_request", { number, body });
}

export async function githubReviewPullRequest(number: number, approve: boolean): Promise<string> {
  assertDesktop();
  return invoke<string>("github_review_pull_request", { number, approve });
}

export async function githubMergePullRequest(number: number): Promise<string> {
  assertDesktop();
  return invoke<string>("github_merge_pull_request", { number });
}

export async function editorsList(): Promise<EditorInfo[]> {
  assertDesktop();
  return invoke<EditorInfo[]>("editors_list");
}

export async function editorOpen(editorId: string): Promise<string> {
  assertDesktop();
  return invoke<string>("editor_open", { editorId });
}

export async function dockerStatus(): Promise<DockerStatus> {
  assertDesktop();
  return invoke<DockerStatus>("docker_status");
}

export async function dockerContainers(): Promise<DockerContainer[]> {
  assertDesktop();
  return invoke<DockerContainer[]>("docker_containers");
}

export async function dockerContainerAction(id: string, action: "start" | "stop"): Promise<string> {
  assertDesktop();
  return invoke<string>("docker_container_action", { id, action });
}

export async function environmentReport(): Promise<EnvironmentReport> {
  assertDesktop();
  return invoke<EnvironmentReport>("environment_report");
}

export async function gitCreateBranch(branch: string): Promise<string> {
  assertDesktop();
  return invoke<string>("git_create_branch", { branch });
}

/* ------------------------------ filesystem ------------------------------ */

export async function readTextFile(path: string): Promise<TextFile> {
  assertDesktop();
  return invoke<TextFile>("read_text_file", { path });
}

export async function writeTextFile(
  path: string,
  content: string,
  expectedModified?: number | null,
): Promise<WriteOutcome> {
  assertDesktop();
  return invoke<WriteOutcome>("write_text_file", {
    path,
    content,
    expectedModified: expectedModified ?? null,
  });
}

export async function createFile(
  parent: string | null,
  name: string,
): Promise<FileEntry> {
  assertDesktop();
  return invoke<FileEntry>("create_file", { parent, name });
}

export async function createDirectory(
  parent: string | null,
  name: string,
): Promise<FileEntry> {
  assertDesktop();
  return invoke<FileEntry>("create_directory", { parent, name });
}

export async function renameEntry(
  path: string,
  newName: string,
): Promise<FileEntry> {
  assertDesktop();
  return invoke<FileEntry>("rename_entry", { path, newName });
}

export async function deleteEntry(path: string): Promise<void> {
  assertDesktop();
  return invoke<void>("delete_entry", { path });
}

/* -------------------------------- terminal ------------------------------- */

/**
 * Run one command. `approved` is only ever set after the user has seen the exact
 * command; the Rust side refuses anything destructive without it.
 */
export async function runCommand(
  command: string,
  cwd?: string,
  options: { approved?: boolean; shell?: string } = {},
): Promise<CommandOutput> {
  assertDesktop();
  return invoke<CommandOutput>("run_command", {
    command,
    cwd: cwd ?? null,
    approved: options.approved ?? false,
    shell: options.shell ?? null,
  });
}

export async function writeTerminalInput(input: string): Promise<void> {
  assertDesktop();
  return invoke<void>("write_terminal_input", { input });
}

export async function terminateTerminal(): Promise<void> {
  assertDesktop();
  return invoke<void>("terminate_terminal");
}

export async function startTerminalSession(
  shell: string,
  cols: number,
  rows: number,
): Promise<string> {
  assertDesktop();
  return invoke<string>("terminal_start", { shell, cols, rows });
}

export async function writeInteractiveTerminal(sessionId: string, input: string): Promise<void> {
  assertDesktop();
  return invoke<void>("terminal_input", { sessionId, input });
}

export async function resizeInteractiveTerminal(
  sessionId: string,
  cols: number,
  rows: number,
): Promise<void> {
  assertDesktop();
  return invoke<void>("terminal_resize", { sessionId, cols, rows });
}

export async function scrollInteractiveTerminal(sessionId: string, delta: number): Promise<void> {
  assertDesktop();
  return invoke<void>("terminal_scroll", { sessionId, delta });
}

export async function clearInteractiveTerminal(sessionId: string): Promise<void> {
  assertDesktop();
  return invoke<void>("terminal_clear", { sessionId });
}

export async function stopTerminalSession(sessionId: string): Promise<void> {
  assertDesktop();
  return invoke<void>("terminal_stop", { sessionId });
}

export async function onTerminalFrame(handler: (frame: TerminalFrame) => void): Promise<() => void> {
  assertDesktop();
  return listen<TerminalFrame>("terminal://frame", ({ payload }) => handler(payload));
}

export async function onTerminalExit(handler: (exit: TerminalExit) => void): Promise<() => void> {
  assertDesktop();
  return listen<TerminalExit>("terminal://exit", ({ payload }) => handler(payload));
}

/* -------------------------------- settings ------------------------------- */

export async function loadSettings(): Promise<Settings> {
  assertDesktop();
  return invoke<Settings>("settings_load");
}

export async function saveSettings(settings: Settings): Promise<Settings> {
  assertDesktop();
  return invoke<Settings>("settings_save", { settings });
}

export async function recentProjects(): Promise<string[]> {
  assertDesktop();
  return invoke<string[]>("recent_projects");
}

/* -------------------------------- system -------------------------------- */

export async function appInfo(): Promise<AppInfo> {
  assertDesktop();
  return invoke<AppInfo>("app_info");
}

export interface UpdateResult {
  updated: boolean;
  message: string;
  output: string;
}

export async function updateApp(path?: string, ghosttyMirrorUrl?: string): Promise<UpdateResult> {
  assertDesktop();
  return invoke<UpdateResult>("update_app", {
    path: path ?? null,
    ghosttyMirrorUrl: ghosttyMirrorUrl ?? null,
  });
}

/** Shut the whole process down (the frontend guards this with a save check). */
export async function exitApp(): Promise<void> {
  assertDesktop();
  return invoke<void>("exit_app");
}

/* ----------------------------- integrations ------------------------------- */
/* Tokens are stored by the existing ai_secret_* commands under the service
 * name (figma, linear, jira, notion, slack); only presence is reported. */

export async function integrationStatus(kind: string): Promise<IntegrationStatus> {
  assertDesktop();
  return invoke<IntegrationStatus>("integration_status", { kind });
}

export async function integrationItems(kind: string): Promise<IntegrationItem[]> {
  assertDesktop();
  return invoke<IntegrationItem[]>("integration_items", { kind });
}

export async function slackPostMessage(channel: string, message: string): Promise<void> {
  assertDesktop();
  return invoke<void>("slack_post_message", { channel, message });
}

/* -------------------------------- plugins --------------------------------- */

export async function pluginsList(): Promise<PluginList> {
  assertDesktop();
  return invoke<PluginList>("plugins_list");
}

export async function pluginSetEnabled(id: string, enabled: boolean): Promise<void> {
  assertDesktop();
  return invoke<void>("plugin_set_enabled", { id, enabled });
}
