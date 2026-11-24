# Agent instructions

Developer Central is a Tauri 2 + React 19 + TypeScript + CodeMirror 6 desktop
workspace. Read `README.md` for the feature overview and `CONTRIBUTING.md`
for the local workflow.

## Rules for work in this repo

- The frontend must never call `invoke` directly. `src/services/backend.ts` is
  the sole backend boundary; add wrappers there and mirror new shapes in
  `src/types.ts`.
- Project file operations must remain inside the open project root (enforced
  in Rust). Never add a path that escapes it.
- Keep tests next to the code (`*.test.ts(x)`). Component tests run under
  happy-dom via a `@vitest-environment happy-dom` docblock; pure logic stays
  in `node`.
- `cargo fmt` is CI-enforced, as is `cargo clippy -- -D warnings`. Run both
  before finishing any Rust change.
- Secrets (AI keys, integration tokens) live in the OS keychain via
  `src-tauri/src/services/secrets.rs`. Never put them in settings JSON, logs,
  chat transcripts, or the browser.
- Plugins are data-only JSON; they must stay that way.

## Runtime notes

- `npm run dev` is browser preview only — native features need
  `npm run tauri dev`.
- Terminal commands time out after 120 s (`DCC_COMMAND_TIMEOUT_SECS` env,
  clamped 5–3600 s).
- AI project context is keyword-ranked lexical retrieval, not embedding
  search (see `src/lib/ai/context.ts`).

## Known limitations (documented, not yet implemented)

- No language server: editor squiggles and the Problems panel come from the
  project's configured typecheck/lint command, not LSP. Completion is keyword +
  document words, *Go to definition* is project content search with declaration
  patterns, and *Rename symbol* is file-scoped whole-word replacement
  (`src/lib/navigation.ts`, `src/editor/completions.ts`).
- Syntax grammars live in `src/editor/languageExtensions.ts`; keep
  `src/lib/languages.ts` free of CodeMirror imports so the initial chunk stays
  small (the editor is lazy-loaded).
- Terminal is per-command spawn (not a PTY); no streaming output to the UI.
- Signed/notarized bundles and a Tauri updater channel are not configured;
  updates pull the source repo and rebuild (`update_app`).
- Figma integration validates the token and links the file browser only.
