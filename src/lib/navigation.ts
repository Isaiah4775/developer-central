/**
 * Text-level navigation helpers: the token under the cursor, finding its
 * declaration in project search hits, and renaming it in the open buffer.
 *
 * There is no language server, so these work on whole words and declaration
 * keywords. That is intentionally conservative: definition returns nothing
 * rather than guessing, and rename is limited to the file you can see.
 */

import { detectLanguage, languageDefinition } from "@/lib/languages";
import { extractSymbols } from "@/lib/symbols";
import type { ContentHit } from "@/types";

const IDENTIFIER = /[A-Za-z_$][\w$]*/g;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Identifier or quoted value at a 1-based line/column. Returns null when the
 * cursor sits on whitespace or punctuation outside a quoted value.
 */
export function wordAt(text: string, line: number, column: number): string | null {
  const lines = text.split("\n");
  const target = lines[line - 1];
  if (target === undefined) return null;

  const index = column - 1;
  const quotedWord = quotedWordAt(target, index);
  if (quotedWord) return quotedWord;

  for (const match of target.matchAll(IDENTIFIER)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (index >= start && index < end) return match[0];
    // A caret directly after a name counts when something other than a space
    // follows it ("foo|()", "foo|;"), but not "const |value".
    const next = target[end];
    if (index === end && next !== undefined && !/\s/.test(next)) return match[0];
  }
  return null;
}

function quotedWordAt(line: string, index: number): string | null {
  let quote = "";
  let start = -1;

  for (let cursor = 0; cursor < line.length; cursor += 1) {
    const character = line[cursor];
    if (!quote) {
      if (character === '"' || character === "'") {
        quote = character;
        start = cursor;
      }
      continue;
    }

    if (character === "\\") {
      cursor += 1;
      continue;
    }
    if (character !== quote) continue;

    if (index > start && index <= cursor) return line.slice(start + 1, cursor);
    quote = "";
    start = -1;
  }

  return quote && index > start ? line.slice(start + 1) || null : null;
}

/** True when this single line declares `name` in the given language. */
export function isDeclaration(language: string, lineText: string, name: string): boolean {
  // Markdown headings are outline entries, not declarations.
  if (languageDefinition(language)?.symbols === "markdown") return false;
  return extractSymbols(language, lineText).some((symbol) => symbol.name === name);
}

/**
 * Best declaration among content-search hits. Prefers a declaration in the file
 * already open, then the shortest path (nearest to the project root).
 */
export function pickDefinition(
  hits: ContentHit[],
  name: string,
  language: string,
  currentPath?: string,
): ContentHit | null {
  const declarations = hits.filter((hit) => {
    const hitLanguage = detectLanguage(hit.path);
    return isDeclaration(hitLanguage === "plaintext" ? language : hitLanguage, hit.text, name);
  });
  if (declarations.length === 0) return null;

  const ranked = [...declarations].sort((a, b) => {
    if (currentPath) {
      const aCurrent = a.path === currentPath ? 0 : 1;
      const bCurrent = b.path === currentPath ? 0 : 1;
      if (aCurrent !== bCurrent) return aCurrent - bCurrent;
    }
    const depth = a.path.split("/").length - b.path.split("/").length;
    if (depth !== 0) return depth;
    return a.line - b.line;
  });

  return ranked[0] ?? null;
}

/** Whole-token occurrences [from, to) in document order. */
export function wordOccurrences(text: string, word: string): { from: number; to: number }[] {
  if (!word) return [];
  const tokenBoundary = /[^A-Za-z0-9_$]/.test(word) ? "[\\w$@./-]" : "[\\w$]";
  const pattern = new RegExp(`(?<!${tokenBoundary})${escapeRegExp(word)}(?!${tokenBoundary})`, "g");
  const spans: { from: number; to: number }[] = [];
  for (const match of text.matchAll(pattern)) {
    const from = match.index ?? 0;
    spans.push({ from, to: from + word.length });
  }
  return spans;
}

/** Valid identifier for a rename target. */
export function isValidIdentifier(name: string): boolean {
  return /^[A-Za-z_$][\w$]*$/.test(name);
}
