# Developer Central

A local-first desktop command center for developers, built with **Tauri 2 + Rust** on
the backend and **React 19 + TypeScript + CodeMirror 6** on the frontend.

It implements the Stage 1 foundation — application shell, project system, editor,
terminal surface, settings and command palette — the Stage 2 AI workspace:
streaming chat against OpenAI-compatible, Anthropic and Google endpoints, with
keychain-held credentials and explicitly attached project context — and the Stage 3
edit loop: the assistant proposes whole files, you review a diff line by line, and
only then does anything reach disk, and you choose the model yourself.

---

## What Stage 1 does

| Area | Behaviour |
| --- | --- |
| **Window shell** | Native macOS window with overlay title bar, draggable header, custom nav, status bar, native app menu, and a quit guard that refuses to discard unsaved edits silently |
| **Project system** | Open any local folder, lazy file tree, create/rename/delete files and folders, refresh, real recent projects, full keyboard navigation in the tree |
| **Editor** | CodeMirror 6 with syntax highlighting (JS/TS, JSON, HTML, CSS, Markdown, Python, Rust, YAML), line numbers, bracket matching, folding, in-file search, multiple tabs, unsaved indicators, save / save all, reload from disk |
| **File safety** | Saves compare the file's modification time and report a conflict instead of silently overwriting changes made outside the app |
| **Session** | Window geometry, open tabs and the active file come back on relaunch; restored paths are re-validated through the Rust sandbox |
| **Terminal** | Integrated panel with command history, `cd` within the project, and real command execution through a strict Rust allowlist (no shell) |
| **Bottom panel** | Terminal, Problems, Output, file search and source control views with resizable height |
| **Command palette** | `⌘K` commands, `⌘P` quick-open file search, keyboard-driven |
| **Settings** | Appearance, editor, terminal, AI providers (full management), integrations, keyboard, security, about — persisted to disk |
| **Theming** | Full dark and light themes plus five accent colours, driven by CSS variables |
| **Layout** | Resizable sidebar and bottom panel, both keyboard adjustable |

## AI workspace

`⌘⇧A` (or the **AI** item in the top navigation) opens a resizable right-hand
workspace. Replies stream from whichever provider is active: any OpenAI-compatible
endpoint (OpenAI, DeepSeek, OpenRouter, custom), Anthropic, or Google Gemini.

- **Credentials** are written to the OS keychain by the Rust layer, falling back to a
  `0600` file only when the keychain is unavailable. The key never enters
  `settings.json` and is never sent back to the UI — settings only reports presence.
- **Context** is attached explicitly: the active file, every open tab, the whole
  project, or the current editor selection. Assembly is budgeted at 24,000 characters
  and the bar under the transcript always states what will be sent and its rough token
  cost, including when a file had to be truncated.
- **Replies** render as Markdown with token counts and a USD cost derived from the
  provider's published per-million prices. Stop cancels between chunks; Retry drops
  the failed turn and re-sends it. Each turn can be copied, and the last reply can be
  regenerated without retyping the prompt.
- **Conversations** persist across launches, keyed by `dcc.ai.chats`; a restored
  transcript is replayed from stored state, never as a live stream.
- **Providers** are managed in Settings → AI providers: add from the catalogue,
  rename, reorder, enable or remove, and set model, endpoint, context window, price,
  temperature and output cap per record. A disabled provider is never used, even when
  it is the selected one.

## Editing files from the workspace

With **Allow file edits** on, the system prompt asks the model for one fenced
```edit path=…``` block per changed file containing the complete new contents.

- Each block becomes a **review card** in the transcript: path, `+added/−removed`
  counts, and a **Review diff** view showing hunks with old and new line numbers.
- **Apply** re-reads the file first. If it changed on disk since the assistant saw it,
  the write is refused and you are asked before overwriting. An open tab is updated
  in place and marked saved; a closed file opens so you can read it.
- Paths are validated before they reach Rust: absolute paths, `..`, backslashes and
  drive letters are rejected, and the Rust sandbox re-checks the path anyway.
- A reply that is still streaming renders its blocks as plain code, so half a file can
  never be applied. Turning edits off removes the protocol from the prompt entirely.

There is still no autonomous agent loop or tool calling: each proposal is a single
turn the user accepts or ignores.

## Chats

Every conversation owns its own stream, so several chats can run at the same time.
Starting a reply in one chat never pauses another, switching away does not cancel
anything, and the header shows how many are streaming.

The chat surface can take the whole workspace instead of sharing it with the
editor: use the expand control in the AI header, the **AI: expand chats to the
main area** command (⌥⌘A), or **Dock to side** to return. In the full view a rail
lists every conversation and marks the ones still streaming.

## Choosing a model

The AI panel has one model picker, and you are the only thing that decides what it
uses. Every enabled provider appears as `Label · model`; the choice is saved with
the rest of your settings and applies to the next chat turn and to agent runs.
There is no classifier, no router model and no hidden second opinion: if the
selected provider is disabled, the first enabled provider is used and the panel
makes that visible.

To use a different model, add a provider in Settings → AI providers, enable it and
pick it in the panel. Model identifiers, base URLs, prices and sampling all live on
the provider record, so switching models is a dropdown change rather than a code
change. The agent uses the same pick — one setting, one model, no surprises.


## Source control

The Source control panel is a working git client for the open project. It lists
staged, unstaged and untracked files, shows a per-file unified diff, stages and
unstages individual files, discards working-tree changes after naming the exact
path in a confirmation, commits what is staged, switches and creates branches,
and pushes or pulls with ahead/behind counts.

Every invocation is argv-only — no shell — and path arguments are validated as
project-relative before they reach git, so the panel cannot operate outside the
folder you opened. Push and pull run off the UI thread with
`GIT_TERMINAL_PROMPT=0`, so they cannot hang on a credential prompt. Pull is
fast-forward only: when histories diverge it reports that instead of inventing a
merge. GitHub pull requests need a stored token and are not part of this stage.

## Getting started

The machine this project was set up on had no system Node.js, so a project-local
toolchain was installed at `.tools/node` (gitignored). Every npm command needs it on
`PATH`:

```bash
export PATH="$PWD/.tools/node/bin:$PATH"
npm install
npm run tauri dev      # launches the desktop app
```

If you already have Node 20+ installed globally, plain `npm install && npm run tauri dev`
works and `.tools/` can be deleted.

Other useful commands:

```bash
npm run build            # tsc --noEmit + vite production build
npm run typecheck        # types only
npm test                 # vitest: shortcuts, paths, languages, costs, Markdown, context budget, line diff, edit parsing, AI store lifecycle
cd src-tauri && cargo test   # Rust tests: path sandbox, command allowlist, mtime conflicts, window geometry
```

A browser tab can render the UI (`npm run dev`), but every filesystem action will
report that the desktop bridge is unavailable. Use `npm run tauri dev` for real work.

To produce and launch a packaged app (debug bundle, no installer):

```bash
npx tauri build --debug --bundles app
open "src-tauri/target/debug/bundle/macos/Developer Central.app"
```

---

## Architecture

```
src/
  App.tsx                 composition root: shell, shortcuts, overlays
  types.ts                shared types mirroring the Rust structs
  components/
    layout/               TitleBar, StatusBar
    sidebar/              Explorer sidebar, plus SearchPanel and GitPanel hosted in the bottom panel
    explorer/             Explorer + recursive TreeNode
    editor/               EditorTabs, EditorArea, CodeEditor, WelcomeView
    ai/                   AiPanel (transcript, composer, context bar), MarkdownView, EditProposalCard (diff review + apply)
    panel/                BottomPanel, TerminalPanel, ProblemsPanel, OutputPanel
    palette/              CommandPalette (commands + files)
    settings/             SettingsDialog with all sections
    ui/                   Icon, SplitPane, Modal, DialogHost, Toasts
  commands/registry.ts    single source of truth for commands + shortcuts
  editor/                 CodeMirror theme, per-tab state cache and view bridge
  hooks/                  global keyboard accelerators, quit guard, session persistence
  lib/                    shortcut parsing/formatting, language detection, path helpers, session snapshot
  services/backend.ts     the only module that calls Tauri `invoke`
  services/ai.ts          streaming bridge, credential helpers, payload builder
  services/edits.ts       applies an accepted proposal with conflict detection
  state/aiStore.ts        conversations, streaming transcript, context, usage totals
  lib/diff.ts             LCS line diff, hunks and stats
  lib/ai/                 provider presets and resolution, cost estimation, context
                          assembly, Markdown, edit-block parsing and the edit protocol
  state/                  zustand app store and promise-based dialogs
  styles/                 design tokens + global stylesheet

src-tauri/src/
  lib.rs                  builder, state, command registration
  state.rs                project root held in Rust
  paths.rs                path canonicalisation / sandbox helpers (+ tests)
  window_state.rs         window geometry save/restore with monitor clamping (+ tests)
  ai/                     provider-agnostic SSE streaming, cancellation, chunk parsing
  commands/               project, filesystem, terminal, settings, system, ai
  services/git.rs         real branch/HEAD read from .git
  services/secrets.rs     OS keychain credential storage with a 0600 file fallback
  services/shell.rs       guarded command runner (+ tests)
```

### Design boundaries

- **No component talks to Tauri directly.** `services/backend.ts` wraps every command,
  so the IPC surface is typed and auditable in one place.
- **The UI never decides what is safe.** The Rust layer owns the project root, validates
  every path and enforces the command allowlist. A malicious or buggy frontend cannot
  read outside the open folder.
- **State is centralised** in a single zustand store; components subscribe to the slices
  they render, so keystrokes do not re-render the whole tree.
- **Editor state is cached per tab.** Undo history, selection and scroll survive tab
  switches, and closing a tab releases its state.
- **Settings have one shape** (`Settings` in Rust + `Settings` in TS) and one writer,
  with a debounce so typing in a field does not hammer the disk.

---

## Security model (Stage 1)

- Every filesystem path is resolved against the open project root, canonicalised, and
  rejected if it escapes (`paths::inside_root`).
- Writes to new files validate the *parent* directory, so symlink escapes still fail.
- Single-segment names for create/rename reject `/`, `\`, `..` and NUL.
- Terminal commands are parsed into argv and executed **without a shell**:
  - metacharacters (`| ; & $ \` > < * ? ~ ( ) { }`) are rejected outright,
  - the binary must be on a read-only allowlist,
  - `git` is limited to `status|branch|log|diff|show|rev-parse|remote|describe`,
  - absolute paths and `..` are refused,
  - working directory is confined to the project,
  - 15 second timeout, 200 KB output cap, stdin closed, git pager disabled.
- Text files over 2 MB and binary files are refused rather than loaded.
- CSP is set in `tauri.conf.json`; there is no network access in Stage 1.

This is deliberately narrower than a real shell. A sandboxed PTY replaces it in a
later stage.

---

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘K` / `Ctrl+K` | Command palette |
| `⌘P` / `Ctrl+P` | Go to file |
| `⌘O` | Open project folder |
| `⌘S` / `⌘⌥S` | Save file / save all |
| `⌘N` | New file |
| `⌘W` | Close editor |
| `⌘B` | Toggle sidebar |
| `⌘⇧A` / `Ctrl+Shift+A` | Toggle the AI workspace |
| `` ⌘` `` | Toggle bottom panel |
| `⌘⇧E` / `⌘⇧F` / `⌘⇧G` | Show explorer / open search / open source control |
| `⌘F`, `⌘G` | Find in file, go to line |
| `⌘,` | Settings |
| `⌘⌥←` / `⌘⌥→` | Previous / next editor |
| `↑ ↓ ← →`, `Home`, `End` | Move through the file tree |

Split handles are focusable: `←/→` or `↑/↓` resize, `Shift` moves faster.

---

## Persistence

- **Settings and recent projects:** `settings.json` in the OS app config directory
  (`~/Library/Application Support/com.developercentral/` on macOS), written by Rust.
- **Window size and position:** `window.json` in the same config directory, written by
  Rust on quit and replayed only where the origin still overlaps a current monitor.
- **Open tabs:** a session snapshot in `localStorage` (`dcc.session`), replayed only for
  the same project and only after every path is re-read through the sandbox.
- **Theme, accent, panel sizes:** `localStorage`, so the first paint is correct before
  Rust responds.

AI credentials live in the OS keychain (generic-password items under
`com.developercentral.ai`), with a `0600` `secrets.json` fallback when the keychain
is unavailable. They never enter the settings file.

On first launch after the rename, `migrate.rs` moves the previous
`com.devcommand.center` data across: the support directory, WebKit's
`localStorage` (open tabs, theme, layout, AI conversations) and each keychain
item, which is read back before the old copy is removed. A marker file in the
new directory keeps it to a single run.

---

## What is intentionally not here

Not implemented: agent tool calling and autonomous multi-step loops, semantic code
indexing, git staging and commits, extensions, automations, and a real PTY. Edits are
single-turn proposals a human applies. The Problems panel says so plainly rather than
showing fabricated diagnostics.

## Versioning

Versions are `x.y.z`. A minor change bumps the patch (`0.4.0` → `0.4.1`); a major
change bumps the minor and resets the patch (`0.4.1` → `0.5.0`). `package.json`,
`tauri.conf.json`, `Cargo.toml` and the About panel move together.
