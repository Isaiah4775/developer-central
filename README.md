# Developer Central

Developer Central is a local-first desktop workspace for developers, built with
Tauri 2, Rust, React 19, TypeScript, and CodeMirror 6.

Open a project folder to edit files, use a native terminal, review Git changes,
work with GitHub, run a coding agent, inspect Docker, and monitor the project from
one interface.

## Features

- **Project workspace:** file explorer, recent projects, keyboard navigation, tabs,
  unsaved-change protection, save-all, disk conflict detection, and session restore.
- **Editor:** syntax highlighting for JavaScript/TypeScript, JSON, HTML, CSS,
  Markdown, Python, Rust, and YAML.
- **Terminal:** native shell execution with project-relative working directories,
  command history, shell syntax, stdin, and process control.
- **AI:** streaming chat, multiple providers, usage and cost tracking, file/project
  context, approval-gated edits, and a bounded coding agent.
- **Git:** status, diffs, staging, commits, branches, sync, merge/rebase operations,
  conflicts, and stashes.
- **GitHub:** list and create issues and pull requests, add comments, approve pull
  requests, and merge them through `gh` CLI.
- **Tools:** launch the project in VS Code, Cursor, or Zed; manage Docker containers;
  and detect project toolchains.
- **Integrations:** Figma, Linear, Jira, Notion, and Slack.
- **Plugins:** validated JSON manifests that add text-insertion commands. Plugins
  cannot execute code.
- **Dashboard:** project, Git, environment, Docker, and AI usage at a glance.

## Getting started

Requirements:

- Node.js 20 or newer
- Rust 1.77 or newer
- Platform packages required by Tauri

Install dependencies and start the desktop app:

```bash
npm install
npm run tauri dev
```

The browser preview (`npm run dev`) provides the interface only. Files, Git,
Docker, the terminal, credentials, and other native features require Tauri.

Build the desktop bundle:

```bash
npm run tauri build -- --bundles app
open "src-tauri/target/release/bundle/macos/Developer Central.app"
```

## Development checks

```bash
npm run typecheck
npm test
npm run build

cd src-tauri
cargo fmt -- --check
cargo test --lib
cargo clippy --all-targets
cargo check
```

GitHub Actions runs frontend tests and builds, Rust tests and Clippy, and a Linux
package smoke test. Tag releases with `v*.*.*` to build macOS, Linux, and Windows
bundles.

## Architecture

```text
src/
  components/       React UI
  commands/         command palette registry
  lib/              language detection, diffing, AI helpers, tests
  services/         the frontend's Tauri/backend boundary
  state/            Zustand application stores

src-tauri/src/
  ai/               provider streaming and cancellation
  commands/         Tauri command modules
  services/         Git, GitHub, shell, diagnostics, secrets, and integrations
  migrate.rs        previous-identifier migration
  state.rs          project and terminal process state
  window_state.rs   window geometry persistence
```

The frontend never calls `invoke` directly: `src/services/backend.ts` is the sole
backend boundary. The open project root is maintained in Rust, and file operations
must remain inside that sandbox.

## Security

- Project file operations are canonicalized and checked against the open project root.
- Terminal commands run through the configured shell with the app's OS permissions.
- Destructive terminal commands require approval.
- AI API keys and integration tokens are stored in the OS keychain. A `0600`
  fallback file is used only when the keychain is unavailable.
- GitHub operations use the authenticated `gh` CLI; Developer Central does not store
  a GitHub token.
- Plugin manifests are data-only and cannot execute code.

## Persistence

On macOS, settings, plugins, recent projects, window state, and credentials are stored
under `~/Library/Application Support/com.developercentral/`. Open tabs and UI layout
are stored in local storage and revalidated against the Rust project sandbox.

The app previously used `com.devcommand.center`. On first launch, `migrate.rs`
copies support data, WebKit storage, and keychain entries to the new identifiers
without overwriting existing data.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Command palette |
| `⌘P` / `Ctrl+P` | Quick open |
| `⌘S` | Save |
| `⌘N` | New file |
| `⌘W` | Close editor |
| ``⌘` `` / `Ctrl+\`` | Toggle terminal |
| `⌘B` / `Ctrl+B` | Toggle sidebar |
| `⌘,` / `Ctrl+,` | Settings |
| `⌘Q` / `Ctrl+Q` | Quit |

## Integration setup

Add integration tokens in **Settings → Integrations**. GitHub requires `gh` to be
installed and authenticated:

```bash
gh auth login
```

Editor launching requires the `code`, `cursor`, or `zed` command-line launcher to be
on `PATH`.

## Plugins

Place a JSON manifest in
`~/Library/Application Support/com.developercentral/plugins/`, then restart the app.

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
