import { estimateTokens } from "./cost";
import type { ContextAttachment, EditorTab } from "@/types";

/** What the user chose to attach, plus a one-shot selection snapshot. */
export interface ContextOptions {
  activeFile: boolean;
  openFiles: boolean;
  project: boolean;
  selection: { path: string; text: string } | null;
  /** The user's latest message, used to rank project files (keyword relevance). */
  query?: string | null;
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
 *
 * Project files are keyword-ranked against the user's query before the
 * budget is applied (see [rankProjectFiles]), so the most relevant files
 * survive truncation. This is lightweight lexical retrieval, not embedding
 * search — see README "Known limitations".
 */
export const CONTEXT_BUDGET = 48_000;
const MAX_FILE_CHARS = 12_000;

const STOP_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "what", "how",
  "why", "when", "where", "which", "who", "use", "using", "can", "you", "our",
  "are", "was", "were", "have", "has", "had",
]);

function queryTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((term) => term.length >= 3 && !STOP_WORDS.has(term));
}

/** Count occurrences of each term in already-lowercased text. */
function termHits(haystack: string, terms: string[]): number {
  let score = 0;
  for (const term of terms) {
    let index = 0;
    while ((index = haystack.indexOf(term, index)) !== -1) {
      score += 1;
      index += term.length;
    }
  }
  return score;
}

/**
 * Rank project files by lexical relevance to `query` (path names weigh more
 * than body text). Ties keep the original snapshot order, and files with no
 * hits keep their input position so unrelated queries don't reorder traffic.
 */
export function rankProjectFiles(query: string | null | undefined, files: ProjectFile[]): ProjectFile[] {
  if (!query) return files;
  const terms = queryTerms(query);
  if (terms.length === 0) return files;
  return files
    .map((file, index) => {
      const path = file.path.toLowerCase();
      const body = file.content.toLowerCase();
      const score = termHits(path, terms) * 4 + termHits(body, terms);
      return { file, index, score };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.file);
}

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
    // Rank by the user's query first so the budget keeps the best files.
    for (const file of rankProjectFiles(options.query, projectFiles)) {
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
