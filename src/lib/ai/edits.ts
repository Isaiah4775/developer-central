/**
 * Edit proposals.
 *
 * The assistant proposes changes as fenced blocks whose info string starts with
 * `edit` and names a project-relative path. Nothing is written until the user
 * reviews the diff and accepts, and the path is validated here before it ever
 * reaches the filesystem layer.
 */
import { parseMarkdown, type MarkdownBlock } from "./markdown";

export interface EditProposal {
  /** Stable per message, so React keys survive re-renders. */
  id: string;
  path: string;
  language: string;
  content: string;
}

const PATH_IN_INFO = /\bpath=("([^"]+)"|'([^']+)'|(\S+))/i;
const LANG_IN_INFO = /\blang=([\w#+.-]+)/i;

/** Project-relative, forward slashes, no traversal, no absolute roots. */
export function isSafeRelativePath(path: string): boolean {
  const cleaned = path.trim();
  if (!cleaned || cleaned.length > 400) return false;
  if (cleaned.startsWith("/") || cleaned.startsWith("~")) return false;
  if (/^[a-zA-Z]:[\\/]/.test(cleaned)) return false;
  if (cleaned.includes("\\") || cleaned.includes("\0")) return false;
  return cleaned
    .split("/")
    .every((part) => part !== "" && part !== "." && part !== "..");
}

function pathFromInfo(info: string): string | null {
  const match = info.match(PATH_IN_INFO);
  if (match) {
    const value = match[2] ?? match[3] ?? match[4] ?? "";
    return isSafeRelativePath(value) ? value.trim() : null;
  }
  // Tolerate ```` ```edit src/app.ts ```` without the `path=` prefix.
  const bare = info.replace(/^edit\b/i, "").trim().split(/\s+/)[0] ?? "";
  return isSafeRelativePath(bare) ? bare : null;
}

/** Turn one fenced block into a proposal, or null when it is ordinary code. */
export function proposalFromBlock(
  block: Pick<MarkdownBlock & { kind: "code" }, "language" | "code">,
  index: number,
): EditProposal | null {
  const info = block.language.trim();
  if (!/^edit\b/i.test(info)) return null;
  const path = pathFromInfo(info);
  if (!path) return null;
  if (block.code.trim() === "") return null;
  return {
    id: `edit-${index}-${path}`,
    path,
    language: (info.match(LANG_IN_INFO)?.[1] ?? "").toLowerCase(),
    content: block.code,
  };
}

/** Every proposal in an assistant reply, in the order the model wrote them. */
export function proposalsIn(source: string): EditProposal[] {
  const proposals: EditProposal[] = [];
  parseMarkdown(source).forEach((block, index) => {
    if (block.kind !== "code") return;
    const proposal = proposalFromBlock(block, index);
    if (proposal) proposals.push(proposal);
  });
  return proposals;
}

/**
 * Prepended to the system prompt when file edits are allowed. Full-file output
 * keeps the change unambiguous: a partial diff needs line numbers the model
 * cannot verify, and a wrong hunk corrupts the file.
 */
export const EDIT_PROTOCOL = [
  "When the user asks you to change code, answer with one fenced block per file, in exactly this form:",
  "",
  "```edit path=relative/path/to/file.ts lang=ts",
  "<the complete new contents of that file>",
  "```",
  "",
  "Rules for edits:",
  "- Use paths relative to the project root, with forward slashes.",
  "- Always write the entire file, never a fragment or a diff.",
  "- Explain the change in one or two sentences before the block.",
  "- Emit a block only for files that actually change.",
  "- The user reviews a diff and applies each edit, so never claim you already saved it.",
].join("\n");
