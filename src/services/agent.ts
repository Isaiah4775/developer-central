/**
 * Agent-side helpers that sit between the loop and the real IDE facilities.
 *
 * Commands deliberately go through `runTerminal`, so every agent command is
 * visible in the integrated terminal exactly as if the user typed it, and the
 * Rust layer applies the same permission rules either way.
 */
import * as backend from "@/services/backend";
import { useAppStore } from "@/state/store";
import type { CommandOutput } from "@/types";

/** Run one command in the integrated terminal, approved by the loop. */
export async function runAgentCommand(
  command: string,
  options: { approved?: boolean; timeoutSecs?: number } = {},
): Promise<CommandOutput | null> {
  return useAppStore.getState().runTerminal(command, {
    approved: options.approved ?? false,
    timeoutSecs: options.timeoutSecs ?? 300,
  });
}

async function exists(path: string): Promise<boolean> {
  try {
    await backend.readTextFile(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Pick a conventional test/build command from the project's manifests. Naming
 * the runner is the agent's job when this guess is wrong; it only saves a turn.
 */
export async function detectCommand(kind: "test" | "build"): Promise<string | null> {
  const candidates: [string, string][] =
    kind === "test"
      ? [
          ["package.json", "npm test"],
          ["Cargo.toml", "cargo test"],
          ["pyproject.toml", "pytest"],
          ["go.mod", "go test"],
        ]
      : [
          ["package.json", "npm run build"],
          ["Cargo.toml", "cargo check"],
          ["tsconfig.json", "tsc --noEmit"],
          ["go.mod", "go build"],
        ];

  for (const [manifest, command] of candidates) {
    if (await exists(manifest)) return command;
  }
  return null;
}

/** One compact line describing a command result for the model and the panel. */
export function describeCommand(command: string, result: CommandOutput): string {
  const parts = [`$ ${command}`, `exit ${result.code}${result.timedOut ? " (timed out)" : ""}`];
  if (result.stdout.trim()) parts.push(result.stdout.trimEnd());
  if (result.stderr.trim()) parts.push(result.stderr.trimEnd());
  return parts.join("\n");
}
