# Developer Central

A local-first desktop workspace for developers. **Tauri 2 + Rust** on the backend,
**React 19 + TypeScript + CodeMirror 6** on the frontend, bundled as a native macOS
app (5.6 MB, no runtime to install).

You open a folder and get a real code editor, a sandboxed terminal, a coding agent
that edits files with your approval, full Git and GitHub workflows, editor/Docker
tooling, five third-party integrations, local plugins, and one dashboard that shows
the project at a glance.

---

## What it does

| Area | Behaviour |
| --- | --- |
| **Window shell** | Native window with overlay title bar, activity rail navigation, status bar, native app menu, and a quit guard that refuses to discard unsaved edits |
| **Projects** | Open any local folder, lazy file tree, create/rename/delete, real recent-projects list, full keyboard navigation |
| **Editor** | CodeMirror 6 with syntax highlighting (JS/TS, JSON, HTML, CSS, Markdown, Python, Rust, YAML), tabs with per-file undo history, unsaved indicators, save/save-all, reload from disk |
| **File safety** | Saves compare modification time and report a conflict instead of overwriting changes made outside the app |
| **Session** | Open tabs, active file, theme and panel sizes come back on relaunch; restored paths are re-validated through the Rust sandbox |
| **Terminal** | Command history, `cd` within the project, real execution through a strict Rust allowlist with no shell |
| **Bottom panel** | Terminal, Problems, Output, Search, Source control, GitHub, Tools, Integrations, Dashboard — resizable, keyboard driven |
| **Command palette** | `⌘K` commands, `⌘P` quick-open file search |
| **AI chat** | Streaming chat against OpenAI, Anthropic, Google, DeepSeek, OpenRouter or any OpenAI-compatible endpoint; per-provider model, temperature, token cap and pricing; attach files or a whole-project snapshot as context |
| **Edit review** | The assistant proposes whole files; you review a line-by-line diff and approve each one before anything reaches disk |
| **Coding agent** | Ten tools (`read_file`, `search`, `list_dir`, `write_file`, `delete_file`, `run`, `run_tests`, `run_build`, `inspect_errors`, `finish`), a bounded step loop (12 by default, up to 40), approval gates for writes, deletes and risky commands, and a stop control that interrupts the run |
| **Git** | Status, staged/unstaged/untracked, diffs, stage/unstage/discard, commit, checkout, create branch, delete (with an explicit force step), push, pull, fetch, merge, rebase, abort, conflict list, stash push/apply/pop/drop |
| **GitHub** | Pull requests and issues for the open repository, read through your own `gh` CLI, so no token is stored by the app |
| **Tools** | Open the project in VS Code, Cursor or Zed; list/start/stop Docker containers; detect project type and installed toolchain versions by running the real binaries |
| **Integrations** | Figma, Linear, Jira, Notion and Slack — token-authenticated, read live data in the Integrations panel, and Slack can post a message after an explicit confirmation |
| **Plugins** | JSON manifests dropped into a folder add commands to the palette that insert text into the editor. Manifests cannot run code |
| **Dashboard** | Project, source control, environment, Docker and AI usage in one view |
| **Usage analytics** | Token and cost totals per provider and model, grouped from recorded replies, with the price stored per reply so later price changes do not rewrite history |
| **Settings** | Appearance, editor, terminal, AI providers, integrations, plugins, keyboard, security, about — persisted to disk |
| **Theming** | Dark and light themes plus five accent colours, driven entirely by CSS variables |

---

## Getting started

```bash
npm install
npm run tauri dev          # full app with the Rust backend
```

A browser-only preview (`npm run dev`) renders the interface but has no backend, so
files, Git and the terminal are unavailable there by design.

Build the app bundle:

```bash
npx tauri build --bundles app
open "src-tauri/target/release/bundle/macos/Developer Central.app"
```

Checks used throughout development:

```bash
npm run typecheck          # tsc --noEmit
npm test                   # vitest
cd src-tauri && cargo test --lib && cargo check
```

---

## Versioning

Versions read `major.minor.NNN`:

| Part | Meaning | Example |
| --- | --- | --- |
| `major` | Milestones, changed over time | `2.0.000` |
| `minor` | New features or minor changes | `1.1.000` |
| `NNN` | Bug-fix counter, zero padded to three digits | `1.0.001` |

Cargo and the Tauri config reject leading zeros in semver, so the manifests hold
`1.1.1` and the app pads the patch group for display (`1.1.001`). Bump the patch for
fixes, the middle group for features, the major group for milestones — in
`package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and the About
fallback in `src/components/settings/SettingsDialog.tsx`.

---

## Architecture

```
src/                        React frontend
  components/
    ai/                     chat workspace, agent activity, edit proposals, usage dashboard
    editor/                 CodeMirror instance, tabs, welcome view
    explorer/               file tree with keyboard navigation
    layout/                 activity rail, title bar, status bar
    palette/                ⌘K command palette
    panel/                  bottom panel: terminal, problems, output, dashboard
    settings/               settings dialog with every section
    sidebar/                source control, GitHub, tools, integrations
    ui/                     shared primitives (Icon, Modal, dialogs)
  commands/registry.ts      every palette command and its shortcut
  lib/ai/                   provider presets, agent tool protocol, cost maths, analytics
  services/backend.ts       the only module that calls Tauri commands
  state/                    zustand stores: app, AI, agent, plugins, dialogs
  styles/                   tokens + global CSS

src-tauri/src/              Rust backend
  ai/                       request building and streaming for each provider kind
  commands/                 one module per surface, registered in lib.rs
  services/
    git.rs                  git workflows, argv only, no shell
    github.rs               `gh` CLI wrapper, JSON parsing
    shell.rs                command parsing, allowlist and permission classification
    secrets.rs              OS keychain storage with a 0600 fallback
    tools.rs                editors, Docker, environment detection
    integrations.rs         Figma, Linear, Jira, Notion, Slack API calls
    plugins.rs              plugin manifest discovery and validation
  migrate.rs                one-time data move from the previous bundle identifier
  state.rs                  the project root, held only in Rust
  window_state.rs           window geometry persistence
```

The frontend never calls `invoke` directly: `src/services/backend.ts` is the single
boundary, so command names and argument shapes live in one place. The project root
lives only in Rust, so the UI cannot widen the sandbox it operates in.

---

## Security model

- **Project sandbox.** Every read and write is canonicalised and checked against the
  open project root, including symlink escapes. Paths outside it are refused.
- **No shell, ever.** Commands are split into argv, so pipes, redirection,
  substitution and globbing are rejected outright, and arguments may not leave the
  project. Commands run with `GIT_TERMINAL_PROMPT=0` and no stdin.
- **Permission classes.** Read-only and build/test commands run freely; anything that
  can delete, overwrite, publish or execute project code is classified `Confirm` and
  runs only after you approve the exact command. `find -delete`/`-exec` and
  `git remote set-url` fall into that class.
- **Bounded output and time.** Commands stop after 15 seconds (whole process group,
  so child processes die too) and output is capped at 200 KB before it reaches the UI.
- **Credentials.** API keys and integration tokens are written to the OS keychain by
  Rust and never returned to the frontend — the UI only learns whether one exists.
  A `0600` `secrets.json` is used only when the keychain is unavailable. GitHub access
  goes through your own `gh`, so the app never holds a GitHub token.
- **External requests** go to fixed, allowlisted hosts per service; the only
  user-supplied URL is the Jira instance, which must be plain `https` with no
  credentials embedded.
- **Plugins cannot execute anything.** A manifest is data: it declares palette
  commands that insert text. Manifests are validated strictly and invalid ones are
  skipped.

---

## Persistence

- **Settings and recent projects:** `settings.json` in
  `~/Library/Application Support/com.developercentral/`, written by Rust.
- **Window size and position:** `window.json` in the same directory, written on quit
  and replayed only where the origin still overlaps a current monitor.
- **Plugins:** JSON manifests in `plugins/` inside the same directory.
- **Open tabs:** a session snapshot in `localStorage` (`dcc.session`), replayed only
  for the same project and after every path is re-read through the sandbox.
- **Theme, accent, panel sizes:** `localStorage`, so the first paint is correct before
  Rust responds.
- **Keys and tokens:** OS keychain, generic-password items under
  `com.developercentral.ai`, one item per provider or service id.

The app previously shipped as *Dev Command Center* under the identifier
`com.devcommand.center`. On first launch after the rename, `migrate.rs` moves the
support directory, WebKit's `localStorage` and each keychain item across; nothing is
overwritten, and an old keychain item is removed only after the new copy reads back.
A marker file keeps that to a single run.

---

## Keyboard

| Shortcut | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Command palette |
| `⌘P` / `Ctrl+P` | Go to file |
| `⌘S` | Save file |
| `⌘N` | New file |
| `⌘W` | Close editor |
| `` ⌘` `` | Toggle terminal panel |
| `⌘B` | Toggle sidebar |
| `⌘,` | Settings |
| `⌘Q` | Quit (guarded when there are unsaved changes) |

CodeMirror handles its own editing keys — including undo/redo, which the app menu
deliberately leaves alone so editor history is not clobbered.

---

## Integrations setup

Each token is pasted in **Settings → Integrations** and stored in the keychain:

| Service | Token |
| --- | --- |
| Figma | Personal access token (Figma → Settings → Security) |
| Linear | Personal API key (Linear → Settings → API) |
| Jira | Atlassian API token, entered as `email:api-token`, plus your instance URL |
| Notion | Internal integration token, with pages shared to that integration |
| Slack | User token (`xoxp-…`) with `channels:read` and `chat:write` |

GitHub needs the `gh` CLI installed and signed in (`gh auth login`); the GitHub panel
explains this instead of failing silently when it is missing. Editor launching needs
the editor's command-line launcher on your `PATH`.

---

## Plugins

Drop a manifest into `~/Library/Application Support/com.developercentral/plugins/`
and restart. `example-plugin.json` in the repository root is a working sample:

```json
{
  "id": "snippets",
  "name": "Snippets",
  "version": "1.0.0",
  "description": "Common text snippets for the editor.",
  "commands": [{ "id": "todo", "title": "Insert TODO", "insert": "TODO: " }]
}
```

Each enabled command appears in `⌘K` and inserts its text at the cursor in the active
editor. Toggle plugins in **Settings → Plugins**.
