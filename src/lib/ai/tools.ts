/**
 * The Stage 4 coding-agent tool protocol.
 *
 * Providers expose plain chat, not native function calling, so a tool call is a
 * fenced `tool` block holding one strict JSON object. Parsing is deliberately
 * unforgiving: an unknown tool, a missing argument, invalid JSON or a path that
 * escapes the project is rejected with a reason that is handed back to the
 * model, never executed.
 */
import { isSafeRelativePath } from "./edits";
import { parseMarkdown } from "./markdown";

export type AgentTool =
  | "read_file"
  | "search"
  | "list_dir"
  | "write_file"
  | "delete_file"
  | "run"
  | "run_tests"
  | "run_build"
  | "inspect_errors"
  | "finish";

export interface ToolCall {
  /** Stable per turn, so React keys and step ids never collide. */
  id: string;
  tool: AgentTool;
  path?: string;
  query?: string;
  content?: string;
  command?: string;
  summary?: string;
}

export interface ParsedToolTurn {
  calls: ToolCall[];
  /** Unusable blocks, explained so the model can correct itself. */
  errors: string[];
}

/** Tool output is clipped before it returns to the model. */
export const MAX_TOOL_OUTPUT = 6_000;

const TOOL_NAMES: AgentTool[] = [
  "read_file",
  "search",
  "list_dir",
  "write_file",
  "delete_file",
  "run",
  "run_tests",
  "run_build",
  "inspect_errors",
  "finish",
];

export const TOOL_PROTOCOL = [
  "You are the coding agent inside a desktop IDE. You act on the user's open project with tools.",
  "",
  "To call a tool, include exactly one fenced block containing one JSON object. You may precede it with a brief, user-facing progress note:",
  "",
  "```tool",
  '{"tool":"read_file","path":"src/App.tsx"}',
  "```",
  "",
  "Tools:",
  '- read_file {"path"} — the full text of one project file.',
  '- search {"query"} — case-insensitive content search; returns path, line and matching text.',
  '- list_dir {"path"} — a directory listing; use "." for the project root.',
  '- write_file {"path","content"} — replace or create a file with the COMPLETE new contents. The user reviews the diff and approves it.',
  '- delete_file {"path"} — delete one file. The user must approve it.',
  '- run {"command"} — run one command through the terminal shell, including pipes, redirects, globs and scripts. Risky commands still require user approval.',
  '- run_tests {"command"?} — run the project tests; omit the command to use the detected runner.',
  '- run_build {"command"?} — run the build or typecheck; omit the command to use the detected one.',
  '- inspect_errors {} — the output of the last command that failed.',
  '- finish {"summary"} — the work is complete and verified.',
  "",
  "Work like this: plan, inspect with search/read_file, change files with write_file, run_tests or run_build, call inspect_errors when something fails, fix it, then finish.",
  "Rules:",
  "- Share concise progress notes and conclusions, not private chain-of-thought or hidden deliberation.",
  "- One tool block per reply. You then receive a TOOL RESULT message and continue.",
  "- Never claim a file changed unless you called write_file for it.",
  "- Always write whole files, never fragments or diffs.",
  "- Search before reading; read only the files you actually need.",
  "- If the user rejects a change, do not simply repeat it — adapt or explain.",
  "- Do not narrate tool syntax; the user sees each step in the activity panel.",
].join("\n");

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/** Parse and validate every tool block in one assistant reply. */
export function parseToolTurn(source: string): ParsedToolTurn {
  const calls: ToolCall[] = [];
  const errors: string[] = [];
  let index = 0;

  for (const block of parseMarkdown(source)) {
    if (block.kind !== "code") continue;
    if (!/^tool\b/i.test(block.language.trim())) continue;
    index += 1;
    const label = `Tool call ${index}`;

    let payload: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(block.code.trim());
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        errors.push(`${label} must be a JSON object with a "tool" field.`);
        continue;
      }
      payload = parsed as Record<string, unknown>;
    } catch {
      errors.push(`${label} was not valid JSON. Reply with one fenced tool block holding one JSON object.`);
      continue;
    }

    const tool = text(payload.tool) as AgentTool | null;
    if (!tool || !TOOL_NAMES.includes(tool)) {
      errors.push(
        `${label} used an unknown tool "${String(payload.tool ?? "")}". Use one of: ${TOOL_NAMES.join(", ")}.`,
      );
      continue;
    }

    const path = text(payload.path)?.trim();
    const query = text(payload.query)?.trim();
    const content = text(payload.content);
    const command = text(payload.command)?.trim();
    const summary = text(payload.summary)?.trim();

    if (path !== undefined && !isSafeRelativePath(path)) {
      errors.push(`${label}: "${path}" is not a project-relative path.`);
      continue;
    }

    const missing = (field: string) =>
      errors.push(`${label} (${tool}) needs a "${field}" string.`);

    if ((tool === "read_file" || tool === "write_file" || tool === "delete_file") && !path) {
      missing("path");
      continue;
    }
    if (tool === "search" && (!query || query.length < 2)) {
      missing("query");
      continue;
    }
    if (tool === "write_file" && content === null) {
      missing("content");
      continue;
    }
    if (tool === "run" && !command) {
      missing("command");
      continue;
    }

    calls.push({
      id: `tool-${index}`,
      tool,
      ...(path ? { path } : {}),
      ...(query ? { query } : {}),
      ...(content !== null ? { content } : {}),
      ...(command ? { command } : {}),
      ...(summary ? { summary } : {}),
    });
  }

  return { calls, errors };
}

/** The line shown in the activity panel for one call. */
export function toolTitle(call: ToolCall): string {
  switch (call.tool) {
    case "read_file":
      return `Reading ${call.path ?? "a file"}`;
    case "search":
      return `Searching for “${call.query ?? ""}”`;
    case "list_dir":
      return `Listing ${call.path && call.path !== "." ? call.path : "the project"}`;
    case "write_file":
      return `Editing ${call.path ?? "a file"}`;
    case "delete_file":
      return `Deleting ${call.path ?? "a file"}`;
    case "run":
      return `Running ${call.command ?? "a command"}`;
    case "run_tests":
      return call.command ? `Running tests: ${call.command}` : "Running tests";
    case "run_build":
      return call.command ? `Building: ${call.command}` : "Running the build";
    case "inspect_errors":
      return "Inspecting errors";
    case "finish":
      return "Finishing";
  }
}

/* ------------------------- command risk (UI hint) ------------------------ */

export type CommandRisk = "safe" | "confirm";

const READ_ONLY = new Set([
  "ls", "pwd", "echo", "cat", "head", "tail", "wc", "file", "date", "whoami", "uname", "stat",
  "basename", "dirname", "rg", "grep", "find", "which", "tree", "du", "diff", "sort", "uniq",
]);
const TESTERS = new Set(["pytest", "vitest", "jest", "tsc", "eslint", "prettier", "ruff", "mypy"]);
const DESTRUCTIVE = new Set([
  "rm", "rmdir", "mv", "dd", "truncate", "shred", "chmod", "chown", "kill", "pkill", "mkfs",
]);
const CODE_RUNNERS = new Set(["node", "python3", "python", "npx", "bunx", "tsx", "deno"]);
const PACKAGE_MANAGERS = new Set(["npm", "yarn", "pnpm", "bun"]);
const SAFE_SCRIPTS = new Set([
  "test", "tests", "build", "check", "lint", "typecheck", "type-check", "format", "verify", "ci",
]);
const SAFE_GIT = new Set([
  "status", "branch", "log", "diff", "show", "rev-parse", "remote", "describe", "ls-files", "blame",
]);

/**
 * Mirrors `services::shell::classify` so the UI can label a command before it
 * runs. Rust stays authoritative: it refuses anything needing approval unless
 * the approval flag is set, whatever the UI believes.
 */
export function classifyCommand(command: string): CommandRisk {
  const parts = command.trim().split(/\s+/);
  const program = parts[0] ?? "";
  const first = parts[1] ?? "";
  if (!program) return "confirm";
  if (DESTRUCTIVE.has(program) || CODE_RUNNERS.has(program)) return "confirm";
  if (READ_ONLY.has(program) || TESTERS.has(program)) return "safe";
  if (program === "git") return SAFE_GIT.has(first) ? "safe" : "confirm";
  if (PACKAGE_MANAGERS.has(program)) {
    if (first === "test" || first === "t" || first === "ci") return "safe";
    if (first === "run" || first === "run-script") {
      return SAFE_SCRIPTS.has(parts[2] ?? "") ? "safe" : "confirm";
    }
    if (first === "--version" || first === "-v" || first === "-V") return "safe";
    return "confirm";
  }
  if (program === "cargo") {
    return ["test", "check", "build", "clippy", "fmt", "metadata", "tree", "doc"].includes(first)
      ? "safe"
      : "confirm";
  }
  if (program === "go") {
    return ["test", "build", "vet", "fmt"].includes(first) ? "safe" : "confirm";
  }
  if (program === "make") return SAFE_SCRIPTS.has(first) ? "safe" : "confirm";
  return "confirm";
}

/** Keep model-bound text bounded and mark the cut honestly. */
export function clipOutput(text: string, limit = MAX_TOOL_OUTPUT): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n… [truncated ${text.length - limit} characters]`;
}
