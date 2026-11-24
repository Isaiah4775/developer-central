# Security Policy

Developer Central is a local-first desktop app. Its security model:

- File operations are canonicalized and confined to the open project root.
- AI and integration secrets live in the OS keychain (0600 fallback file only
  when the keychain is unavailable). The frontend never holds a secret.
- Terminal commands run with the user's OS permissions; commands matching the
  destructive heuristic require approval and are written to the audit log
  (`terminal-audit.jsonl`, with inline secrets redacted). The heuristic is a
  UX nudge, not a sandbox.
- GitHub operations go through the authenticated `gh` CLI; no token is stored.
- Plugins are data-only JSON manifests and cannot execute code.
- The frontend/backend contract is a single `invoke` boundary
  (`src/services/backend.ts`).

## Reporting a vulnerability

Do **not** open a public issue for security bugs. Email the project owner
(see the repository's commit history for contact details) with:

1. A description of the issue and its impact.
2. Steps to reproduce (affects runtime: desktop app / browser preview).
3. Any logs or proof-of-concept, with secrets redacted.

We acknowledge reports within 7 days and aim to ship a fix or mitigation
within 30 days for high-severity issues. Please allow reasonable time for a
release before publishing details.

## Bundle signing (not yet configured)

Releases are currently unsigned. To ship signed + notarized bundles:

1. Generate an updater signing key: `npm run tauri -- sign generate`
   (or `tauri sign generate`).
2. Store the private key in the `TAURI_SIGNING_PRIVATE_KEY` GitHub secret and
   the public key in the Tauri updater configuration.
3. For macOS, configure an Apple Developer ID certificate + notarization
   (see Tauri bundle signing docs).

Until then, the in-app updater (`update_app`, which pulls the source repo and
rebuilds) is the only update channel and must only be run from a trusted
checkout.
