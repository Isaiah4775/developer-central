# Developer Central

Developer Central is a local-first desktop workspace for developers, built with
Tauri, Rust, React, TypeScript, and CodeMirror.

Open a project folder to edit files, use a native terminal, review Git changes,
work with GitHub, run a coding agent, inspect Docker, and monitor the project from
one interface.

## Features

- **Project workspace:** file explorer, recent projects, keyboard navigation, tabs,
  unsaved-change protection, save-all, disk conflict detection, and session restore.
- **Editor:** highlighting for 30+ languages, tabs with undo history per file,
  autocomplete, bracket/tag closing, multi-cursor, folding, search/replace,
  problems squiggles from your project's typecheck, outline panel, go to
  symbol/definition, rename in file, hover diagnostics, minimap, optional Vim
  keybindings, cross-file declaration hovers and symbol highlighting, and
  format document / format on save.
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

## AI providers

Configure OpenAI, Anthropic, Google, DeepSeek, OpenRouter, or an OpenAI-compatible
endpoint such as a local Ollama server. Multiple providers can be saved, but only
enabled providers can be selected.

The coding agent exposes strictly validated project tools: read, search, list,
edit, delete, run commands, run tests, run a build, and inspect failures. File and
delete operations remain project-relative, and potentially destructive actions
require approval.

## Getting started

Requirements:

- Node.js 20 or newer
- Rust 1.96 or newer
- Zig 0.17.x (required to build the terminal engine on Linux and
  Windows)
- Platform packages required by Tauri

Linux packages for the release workflow include WebKitGTK 4.1, AppIndicator,
librsvg, and GLib development files.

The interactive terminal uses `libghostty-vt` for terminal emulation and
`portable-pty` for process and PTY management. Its first build downloads the
pinned Ghostty VT sources and dependencies; subsequent builds use Cargo's
cache.

Remote workspaces use the system `sshfs` client. SSH agent and `~/.ssh/config`
authentication are supported by the system client; Developer Central does not
store SSH passwords or private keys.

Install dependencies and start the desktop app:

```bash
npm install
npm run tauri dev
```

The browser preview (`npm run dev`) provides the interface only. Files, Git,
Docker, the terminal, credentials, and other native features require Tauri.

Build the desktop bundle:

```bash
npm run tauri build
```

The build uses the current platform's Tauri configuration and outputs installers or
bundles in `src-tauri/target/release/bundle/`.

## Development checks

```bash
npm run typecheck
npm test
npm run build

cd src-tauri
cargo fmt -- --check
cargo test --lib
cargo clippy --all-targets -- -D warnings
cargo check
```

GitHub Actions runs frontend typecheck/tests/build, Rust formatting, tests and
Clippy (warnings-as-errors), and package smoke tests on macOS, Linux, and
Windows. Tag releases with `v*.*.*` to build macOS, Linux, and Windows bundles.
See `CONTRIBUTING.md`.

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

## Known limitations

- **Editor:** highlighting for 30+ languages (JS/TS, JSON, HTML, CSS,
  Markdown, Python, Rust, YAML, TOML, C/C++, Java, C#, Kotlin, Scala, Groovy,
  Go, Ruby, SQL, Swift, Lua, Perl, Haskell, Erlang, Dart, CMake, Dockerfile,
  Makefile, diff, CSV), detected from the extension, known filenames and
  shebangs.

  There is **no language server**, so
  - completion offers the language's keywords plus words already in the file —
    it is not type-aware and will not suggest members of an object;
  - *Go to definition* is project content search plus per-language declaration
    patterns (it finds a declaration line, not a resolved symbol);
  - *Rename symbol* renames whole-word occurrences **in the open file only**,
    by design: a project-wide text rename without a parser would rewrite
    strings and comments in other files;
  - *Hover* shows the closest diagnostic and project-indexed declarations;
    symbol resolution is based on declaration patterns, not type information.

  Diagnostics (Problems) and the editor's lint squiggles/gutter/`F8` run the
  project's configured typecheck/lint/compiler command on demand and after
  saves. *Format document* / *Format on save* shell out to `prettier`,
  `rustfmt`, `black`, `gofmt` or `shfmt` and fail loudly when one is missing.
- **Editor, structural gaps:** no split view, no debugger, no git gutter/
  blame, no sticky scroll, no snippets, and no semantic refactors. Vim
  keybindings, the minimap, the outline panel and format-on-save are opt-in
  editor settings (Settings → Editor).
- **Terminal:** commands run as one-shot shell spawns (not a PTY), with a
  120 s timeout (`DCC_COMMAND_TIMEOUT_SECS`, clamped to 5–3600 s) and no
  streamed output. Interactive programs that need a TTY will not work well.
- **AI context:** the open project is always available to chat and agent
  requests. Files are keyword-ranked against your prompt (not embedding/codebase
  search) within a 48,000-character context budget; project tools can inspect
  files omitted by that budget.
  Provider prices/costs are manually configured and should be kept current.
- **Integrations:** Figma validates the token and links the file browser only
  (the Figma API cannot enumerate your files). Git/GitHub shell out to
  `git`/`gh` rather than using libgit2 or the REST API.
- **Updates/signing:** the in-app updater checks GitHub over HTTPS, maintains
  a managed source clone in the user's cache, and rebuilds locally. On macOS,
  it replaces the running app and restarts automatically; the local build
  preserves ad-hoc signing and does not require an Apple Developer ID. Git,
  Node/npm, the Tauri build toolchain and platform dependencies must be
  installed. Settings → About accepts an optional trusted Ghostty release
  mirror base URL for restricted networks; leave it blank to use upstream.
  Mirror downloads are checked against Ghostty's pinned SHA-256 hashes. See
  `SECURITY.md` to configure Developer ID signing.

## GitHub setup

Install the GitHub CLI and authenticate the account that owns or contributes to
the project:

```bash
gh auth login
```

Developer Central does not store a GitHub token; GitHub operations run through
`gh` and use the active CLI account.

## Integration setup

Add the token or credential for a service in **Settings → Integrations**:

| Service | Credential |
| --- | --- |
| Figma | Personal access token |
| Linear | Personal API key |
| Jira | Atlassian API token; enter `email:api-token` |
| Notion | Internal integration token |
| Slack | User token with `channels:read` and `chat:write` |

Slack channel messages are sent only after confirmation.

Editor launching requires the `code`, `cursor`, or `zed` command-line launcher to be
on `PATH`.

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
