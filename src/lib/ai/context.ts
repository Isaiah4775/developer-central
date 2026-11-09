import { estimateTokens } from "./cost";
import type { ContextAttachment, EditorTab } from "@/types";

/** What the user chose to attach, plus a one-shot selection snapshot. */
export interface ContextOptions {
  activeFile: boolean;
  openFiles: boolean;
  project: boolean;
  selection: { path: string; text: string } | null;
}

export interface ProjectFile {
  path: string;
  content: string;
}

export interface BuiltContext {
  text: string;
  attachments: ContextAttachment[];
  chars: number;
  tokens: number;
  truncated: boolean;
}

/**
 * Hard ceiling on attached context. Anything beyond this is dropped with a
 * visible marker rather than silently blowing the model's window.
 */
export const CONTEXT_BUDGET = 24_000;
const MAX_FILE_CHARS = 12_000;

export const DEFAULT_CONTEXT: ContextOptions = {
  activeFile: true,
  openFiles: false,
  project: false,
  selection: null,
};

/** Wrap each source so the model can see where a snippet came from. */
export function assembleContext(
  options: ContextOptions,
  tabs: EditorTab[],
  activeTab: EditorTab | null,
  projectFiles: ProjectFile[],
): BuiltContext {
  const sections: string[] = [];
  const attachments: ContextAttachment[] = [];
  const seen = new Set<string>();
  let used = 0;
  let truncated = false;

  const add = (
    path: string,
    content: string,
    kind: ContextAttachment["kind"],
    label: string,
  ) => {
    const body = content.trim();
    if (!body || seen.has(path)) return;

    const room = CONTEXT_BUDGET - used;
    if (room <= 0) {
      truncated = true;
      return;
    }

    const limit = Math.min(MAX_FILE_CHARS, room);
    const clipped = body.length > limit;
    const text = clipped ? body.slice(0, limit) : body;
    if (clipped) truncated = true;

    sections.push(`<file path="${path}">\n${text}\n</file>`);
    attachments.push({ kind, label, path, chars: text.length });
    seen.add(path);
    used += text.length;
  };

  if (options.selection) {
    add(
      `${options.selection.path}#selection`,
      options.selection.text,
      "selection",
      "Selected code",
    );
  }

  if (options.activeFile && activeTab) {
    add(activeTab.path, activeTab.content, "file", activeTab.title);
  }

  if (options.openFiles) {
    for (const tab of tabs) {
      if (tab.path === activeTab?.path) continue;
      add(tab.path, tab.content, "file", tab.title);
    }
  }

  if (options.project) {
    for (const file of projectFiles) {
      add(file.path, file.content, "project", file.path);
    }
  }

  const text = sections.join("\n\n");
  return {
    text,
    attachments,
    chars: used,
    tokens: estimateTokens(text),
    truncated,
  };
}

/** Human summary for the context bar, e.g. "2 files · ~1.4k tokens". */
export function describeContext(context: BuiltContext): string {
  if (context.attachments.length === 0) return "No context";
  const files = context.attachments.length;
  const label = files === 1 ? "1 source" : `${files} sources`;
  const tokens =
    context.tokens >= 1000
      ? `${(context.tokens / 1000).toFixed(1)}k`
      : String(context.tokens);
  return `${label} · ~${tokens} tokens${context.truncated ? " · truncated" : ""}`;
}
