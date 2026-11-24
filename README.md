# Developer Central

Developer Central is a desktop workspace that keeps project files, source control, terminal work, AI assistance, integrations, and Docker in one interface.

Built with Tauri 2, Rust, React 19, TypeScript, and CodeMirror 6.

## What you can do

- **Work in a project.** Open a folder, browse files, create, rename, and delete entries, and manage multiple editor tabs. The app restores recent projects, tabs, and window layout.
- **Edit with confidence.** Get syntax highlighting, search, save-all, and protection against overwriting a file that changed on disk.
- **Use the shell.** Run commands in a native terminal with project-relative paths, command history, stdin support, and process control.
- **Track source control.** Inspect status and diffs, stage changes, create commits and branches, switch branches, sync with remotes, manage conflicts and stashes, and merge or rebase.
- **Use GitHub from the workspace.** View pull requests and issues, create entries, add comments, approve pull requests, and merge through an authenticated GitHub CLI.
- **Work with Docker.** Check the Docker engine and inspect or manage containers from the Tools panel.
- **Talk to an AI coding agent.** Stream chat, switch providers, include project context, review proposed file edits, and track token use and cost.
- **Connect external services.** Bring in Figma, Linear, Jira, Notion, and Slack; view supported data and send Slack messages with confirmation.
- **Extend commands.** Add data-only JSON plugin manifests that provide text-insertion commands. Plugins cannot execute code.
- **See project health at a glance.** The dashboard summarizes project files, Git state, detected toolchains, Docker status, open tabs, and AI usage.

## AI providers

Configure OpenAI, Anthropic, Google, DeepSeek, OpenRouter, or an OpenAI-compatible endpoint such as a local Ollama server. Multiple providers can be saved, but only enabled providers can be selected.

The coding agent exposes strictly validated project tools: read, search, list, edit, delete, run commands, run tests, run a build, and inspect failures. File and delete operations remain project-relative, and potentially destructive actions require approval.

## Getting started

### Requirements

- Node.js 20 or newer
- Rust 1.77 or newer
- Platform dependencies required by Tauri 2

Linux packages for the release workflow include WebKitGTK 4.1, AppIndicator, librsvg, and GLib development files.

### Run in development

```bash
npm install
npm run tauri dev
```

`npm run dev` starts the browser preview only. File access, Git, Docker, the terminal, credentials, and integrations require the desktop runtime.

### Create a desktop build

```bash
npm run tauri build
```

The build uses the current platform's Tauri configuration and outputs installers or bundles in `src-tauri/target/release/bundle/`.

## GitHub setup

Install the GitHub CLI and authenticate the account that owns or contributes to the project:

```bash
gh auth login
```

Developer Central does not store a GitHub token. GitHub operations run through `gh` and use the active CLI account.

## Integration setup

Open **Settings → Integrations** and add the token or credential for a service:

| Service | Credential |
| --- | --- |
| Figma | Personal access token |
| Linear | Personal API key |
| Jira | Atlassian API token; enter `email:api-token` |
| Notion | Internal integration token |
| Slack | User token with `channels:read` and `chat:write` |

Slack channel messages are sent only after confirmation.

## Plugins

Plugins are JSON manifests stored in the app support directory:

```text
macOS: ~/Library/Application Support/com.developercentral/plugins/
Windows: %APPDATA%\com.developercentral\plugins\
Linux: $XDG_CONFIG_HOME/com.developercentral/plugins/
```

Restart the app after adding or changing a manifest.

```json
{
  "id": "snippets",
  "name": "Snippets",
  "version": "1.0.0",
  "description": "Text insertion commands.",
  "commands": [
    {
      "id": "todo",
      "title": "Insert TODO",
      "insert": "TODO: "
    }
  ]
}
```

## Development checks

```bash
npm run typecheck
npm test
npm run build

cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo test --manifest-path src-tauri/Cargo.toml --lib
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
cargo check --manifest-path src-tauri/Cargo.toml
```

GitHub Actions runs frontend tests and builds, Rust tests and Clippy, and a Linux package smoke test. Pushing a `v*.*.*` tag publishes release drafts for macOS, Linux, and Windows.

## Architecture

```text
src/
  components/       React interface
  commands/         command palette registry
  lib/              AI, language, diff, and session helpers
  services/         frontend boundary for Tauri commands
  state/            Zustand application stores

src-tauri/src/
  ai/               provider streaming and cancellation
  commands/         Tauri command modules
  services/         Git, GitHub, shell, diagnostics, secrets, and integrations
  migrate.rs        previous-identifier migration
  state.rs          project and terminal process state
  window_state.rs   window geometry persistence
```

The frontend uses `src/services/backend.ts` as its single Tauri boundary. Rust maintains the open project root and restricts file operations to it.

## Security and persistence

- File paths are resolved and checked against the open project root before reading or writing.
- Saves detect external modification and prevent the editor from overwriting a changed file.
- Terminal commands use the configured shell and app process permissions. Risky commands require approval.
- AI keys and integration tokens use the OS keychain. If unavailable, the app uses a `0600` fallback file.
- GitHub credentials remain managed by `gh`; Developer Central does not store a GitHub token.
- Plugin manifests are treated as data and cannot execute code.
- Settings, plugins, recent projects, window state, and credentials are stored in the platform app-support directory. Tabs and UI layout use local storage and are validated against the project root when restored.

The app previously used the identifier `com.devcommand.center`. On first launch, migration copies compatible support data, WebKit storage, and keychain entries to `com.developercentral` without overwriting existing data.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Command palette |
| `⌘P` / `Ctrl+P` | Quick open |
| `⌘S` / `Ctrl+S` | Save |
| `⌘N` / `Ctrl+N` | New file |
| `⌘W` / `Ctrl+W` | Close editor tab |
| ``⌘` `` / `Ctrl+\`` | Toggle terminal |
| `⌘B` / `Ctrl+B` | Toggle sidebar |
| `⌘,` / `Ctrl+,` | Open settings |
| `⌘Q` / `Ctrl+Q` | Quit |
