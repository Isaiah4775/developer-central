# Changelog

All notable changes to Developer Central are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).
Releases are tagged `v*.*.*` and build macOS, Linux, and Windows bundles.

## [1.1.1] - Unreleased verification pass

### Added — editor / IDE
- Language support for 30+ languages (C/C++, Java, C#, Kotlin, Scala, Groovy,
  Go, Ruby, SQL, Swift, Lua, Perl, Haskell, Erlang, Dart, CMake, PowerShell,
  TOML, Dockerfile, diff, CSV) via official CodeMirror packs and legacy stream
  modes; detection also covers `Dockerfile`, `Makefile`, `CMakeLists.txt` and
  shebang lines.
- Autocomplete (language keywords + document words), auto-closing brackets and
  HTML tags, rectangular selection and crosshair cursor.
- Hover tooltips: closest diagnostic, or the identifier's declaration/occurrence
  count.
- Outline panel with symbol extraction for JS/TS, Python, Rust, Go, JVM-family,
  Ruby, Shell and Markdown headings; *Go to symbol* (`⌘⇧O`).
- *Go to definition* — `F12` or ⌘/Ctrl+click, project content search plus
  declaration patterns — and *Rename symbol in file* (`F2`). Function-key
  shortcuts now work while the editor has focus (the contenteditable used to
  swallow them).
- Canvas minimap with click-to-jump, opt-in Vim keybindings (lazy-loaded, ~120 kB
  only when enabled), and `Format document` (`⌘⌥L`) / format-on-save backed by
  `prettier`, `rustfmt`, `black`, `gofmt`, `shfmt` through a new `format_file`
  command.
- Editor settings for Vim mode, minimap, outline panel and format-on-save,
  mirrored in Rust `EditorSettings` and exposed in Settings → Editor.

### Added
- Terminal commands now have a 120 s default timeout (`DCC_COMMAND_TIMEOUT_SECS`
  to override, clamped to 5–3600 s) and report `timedOut` instead of hanging.
- Destructive-command approval now sees through `command`/`env`/`xargs`
  wrappers and shell escaping (`\rm`).
- Project context is keyword-ranked against the user's prompt before the
  context budget is applied (48,000 chars).
- Editor caches are bounded LRU (50 tabs); CodeMirror gains `scrollPastEnd`,
  `foldKeymap`, and lint squiggles/gutter (`@codemirror/lint`) fed by the
  project's typecheck on save — still no language server.
- First component tests (`ErrorBoundary`) and editor-cache tests; `happy-dom` +
  Testing Library added as devDependencies.
- `LICENSE`, `CHANGELOG.md`, `SECURITY.md`, `CONTRIBUTING.md`, and `AGENTS.md`.

### Changed
- Production bundle split into vendor chunks (`vendor-react`,
  `vendor-codemirror` core/grammars/legacy-modes/vim, `vendor-tauri`) with
  lazy-loaded editor, AI, palette and settings surfaces; chunk budget lowered
  from 1200 kB to 500 kB. The initial shell (index + React vendor chunk) is
  ~347 kB (~107 kB gzip) and the editor loads with the first file. Vendor
  chunks are assigned by package prefix, so adding a grammar needs no config
  change.
- `@/lib/languages` is now free of CodeMirror imports (grammars live in
  `@/editor/languageExtensions`) so state, search and tabs no longer pull the
  editor bundle into the initial chunk. Detection, labels, grammar ids, symbol
  groups and keyword groups now share one language table.
- `src/styles/global.css` is split into per-feature sheets (`base.css`,
  `sidebar.css`, `editor.css`, `panels.css`, `ai.css`, …) imported in cascade
  order; the emitted CSS bundle is unchanged.
- CI now runs `cargo fmt --check`, `typecheck`, and Clippy with `-D warnings`,
  and package-smoke tests run on macOS, Linux, and Windows.
- `package-lock.json` version synced to 1.1.1.

### Security / dependency notes
- vitest upgraded 3.2.7 → 5.1.1 (clears GHSA-82fw-gwwq-j7x9,
  GHSA-qxg6-89mg-rqv8, GHSA-5gmw-xhrv-c9v3; `npm audit` is now clean). The
  test pool is pinned to `threads` in `vite.config.ts` because vitest 5's
  default `forks` pool is incompatible with the Bun developer runtime; CI
  (Node) is unaffected.

### Fixed
- Clippy: `IntegrationsSettings` manual `Default` now derives; replaced
  Rust-1.82-only `is_none_or` with an MSRV-1.77-compatible check; `?` operator.
- Rust formatting drift across 14 files (caught by the new CI fmt gate).
