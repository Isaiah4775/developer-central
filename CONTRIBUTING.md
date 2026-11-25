# Contributing to Developer Central

## Setup

Requires Node.js 20+ and Rust 1.77+ (Bun 1.4 can substitute for npm locally;
the repo's lockfile is `package-lock.json` and CI uses `npm ci`).

```bash
npm install
npm run tauri dev
```

## Required checks (mirrors CI)

Before opening a pull request, all of these must pass:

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

CI fails if `cargo fmt` is unformatted anywhere — run `cargo fmt` on
`src-tauri/` and commit the result.

## Conventions

- The frontend never calls `invoke` directly; route everything through
  `src/services/backend.ts`.
- Keep file operations inside the open project root (the backend enforces it).
- New Tauri commands: add the command, register it in `src-tauri/src/lib.rs`,
  add a typed wrapper in `backend.ts`, and mirror any new shape in `src/types.ts`.
- Tests: unit tests live next to the code they cover (`*.test.ts` / `*.test.tsx`).
  Component tests use Testing Library + happy-dom (see
  `src/components/ui/ErrorBoundary.test.tsx`).
- Secrets never enter settings JSON, chat, logs, or the browser — they go
  through the Rust secrets service (OS keychain).

## VS Code

The workspace recommends Rust Analyzer and CodeLLDB and includes tasks for
frontend checks, Rust checks, and builds. Use **Developer Central: Rust backend**
from Run and Debug to build and launch the native app under the debugger; the
launch task starts the Vite dev server automatically. The configuration assumes
Node.js and Rust are available on `PATH`.

## Before you push

Run the full check list above locally. If CI goes red on formatting alone,
that counts as a defect — the gate is deliberately warnings-as-errors.
