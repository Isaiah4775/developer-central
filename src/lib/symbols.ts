/**
 * Lightweight, language-aware symbol extraction for the outline panel and
 * go-to-symbol. This is pattern matching over source text, not a parser: it is
 * fast and dependency-free, and it is deliberately conservative (it prefers
 * missing a symbol to inventing one).
 */

import { detectLanguage, languageDefinition, type SymbolGroup } from "@/lib/languages";

export type SymbolKind =
  | "function"
  | "class"
  | "method"
  | "interface"
  | "type"
  | "struct"
  | "enum"
  | "trait"
  | "impl"
  | "const"
  | "heading"
  | "section";

export interface SymbolEntry {
  name: string;
  kind: SymbolKind;
  line: number;
  /** 1-based column of the name. */
  column: number;
}

export interface WorkspaceFile {
  path: string;
  content: string;
  language?: string;
}

export interface WorkspaceSymbol extends SymbolEntry {
  path: string;
}

const MAX_SYMBOLS = 500;

interface Rule {
  kind: SymbolKind;
  /** Capture group 1 holds the name. */
  pattern: RegExp;
}

const JS_RULES: Rule[] = [
  { kind: "class", pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)/ },
  { kind: "interface", pattern: /^\s*(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/ },
  { kind: "type", pattern: /^\s*(?:export\s+)?type\s+([A-Za-z_$][\w$]*)/ },
  { kind: "enum", pattern: /^\s*(?:export\s+)?(?:const\s+)?enum\s+([A-Za-z_$][\w$]*)/ },
  { kind: "function", pattern: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/ },
  { kind: "const", pattern: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/ },
  { kind: "method", pattern: /^\s{2,}(?:public\s+|private\s+|protected\s+|static\s+|readonly\s+|async\s+|get\s+|set\s+)*([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*(?::[^{;]+)?\{?\s*$/ },
];

const PY_RULES: Rule[] = [
  { kind: "class", pattern: /^\s*class\s+([A-Za-z_]\w*)/ },
  { kind: "function", pattern: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/ },
  { kind: "const", pattern: /^([A-Z][A-Z0-9_]{2,})\s*=/ },
];

const RS_RULES: Rule[] = [
  { kind: "struct", pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?struct\s+([A-Za-z_]\w*)/ },
  { kind: "enum", pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?enum\s+([A-Za-z_]\w*)/ },
  { kind: "trait", pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?trait\s+([A-Za-z_]\w*)/ },
  { kind: "impl", pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?impl(?:<[^>]*>)?\s+([A-Za-z_]\w*)/ },
  { kind: "function", pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:const\s+)?(?:unsafe\s+)?fn\s+([A-Za-z_]\w*)/ },
  { kind: "type", pattern: /^\s*(?:pub(?:\([^)]*\))?\s+)?type\s+([A-Za-z_]\w*)/ },
];

const GO_RULES: Rule[] = [
  { kind: "function", pattern: /^\s*func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/ },
  { kind: "struct", pattern: /^\s*type\s+([A-Za-z_]\w*)\s+struct/ },
  { kind: "interface", pattern: /^\s*type\s+([A-Za-z_]\w*)\s+interface/ },
  { kind: "type", pattern: /^\s*type\s+([A-Za-z_]\w*)\s+/ },
];

const JAVA_RULES: Rule[] = [
  { kind: "class", pattern: /^\s*(?:(?:public|private|protected|abstract|final|static)\s+)*(?:class|record)\s+([A-Za-z_]\w*)/ },
  { kind: "interface", pattern: /^\s*(?:(?:public|private|protected)\s+)*interface\s+([A-Za-z_]\w*)/ },
  { kind: "enum", pattern: /^\s*(?:(?:public|private|protected)\s+)*enum\s+([A-Za-z_]\w*)/ },
  { kind: "method", pattern: /^\s{2,}(?:(?:public|private|protected|static|final|abstract|synchronized)\s+)+[\w<>[\],\s.?]+\s+([A-Za-z_]\w*)\s*\(/ },
];

const RUBY_RULES: Rule[] = [
  { kind: "class", pattern: /^\s*class\s+([A-Z]\w*)/ },
  { kind: "interface", pattern: /^\s*module\s+([A-Z]\w*)/ },
  { kind: "function", pattern: /^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!=]?)/ },
];

const SHELL_RULES: Rule[] = [
  { kind: "function", pattern: /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{/ },
];

function cssSymbols(text: string): SymbolEntry[] {
  const out: SymbolEntry[] = [];
  text.split("\n").forEach((line, index) => {
    const selector = /^\s*([^{}]+)\{/.exec(line)?.[1];
    if (!selector || line.trimStart().startsWith("/*")) return;
    for (const match of selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) {
      const name = match[1];
      if (!name) continue;
      out.push({
        name,
        kind: "class",
        line: index + 1,
        column: line.indexOf(`.${name}`) + 2,
      });
    }
  });
  return out;
}

/** Rule set per `LanguageDefinition.symbols` group; Markdown is not line-based. */
const SYMBOL_RULES: Record<Exclude<SymbolGroup, "markdown" | "css">, Rule[]> = {
  js: JS_RULES,
  python: PY_RULES,
  rust: RS_RULES,
  go: GO_RULES,
  jvm: JAVA_RULES,
  ruby: RUBY_RULES,
  shell: SHELL_RULES,
};

/** Control keywords that can slip through method-shaped patterns. */
const CONTROL_KEYWORDS = new Set(["if", "for", "while", "switch", "catch", "return", "else"]);

/** Markdown headings become the outline. */
function markdownSymbols(text: string): SymbolEntry[] {
  const out: SymbolEntry[] = [];
  text.split("\n").forEach((line, index) => {
    const match = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) return;
    const level = match[1].length;
    out.push({
      name: match[2],
      kind: level <= 2 ? "heading" : "section",
      line: index + 1,
      column: match[1].length + 2,
    });
  });
  return out;
}

/** Extract symbols for one file. Returns at most MAX_SYMBOLS entries. */
export function extractSymbols(language: string, text: string): SymbolEntry[] {
  const definition = languageDefinition(language);
  const group = definition?.symbols;
  if (!group) return [];
  if (group === "markdown") return markdownSymbols(text).slice(0, MAX_SYMBOLS);
  if (group === "css") return cssSymbols(text).slice(0, MAX_SYMBOLS);

  const rules = SYMBOL_RULES[group];
  const hashComments = definition?.hashComments === true;
  const lines = text.split("\n");
  const out: SymbolEntry[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    // Skip comments cheaply; a symbol defined in a comment is a false positive.
    const trimmed = line.trimStart();
    if (
      trimmed.startsWith("//") ||
      trimmed.startsWith("/*") ||
      // Continuation lines of a block comment (" * text").
      trimmed.startsWith("*") ||
      // Rust `#[derive(..)]`, C `#include` and friends must not be skipped.
      (hashComments && trimmed.startsWith("#"))
    ) {
      continue;
    }

    for (const rule of rules) {
      const match = rule.pattern.exec(line);
      if (!match) continue;
      const name = match[1];
      if (!name) continue;
      // `new` stays: it is a legitimate constructor name in Rust, Java, Go and C#.
      if (CONTROL_KEYWORDS.has(name)) continue;
      out.push({
        name,
        kind: rule.kind,
        line: index + 1,
        column: line.indexOf(name) + 1,
      });
      break;
    }
    if (out.length >= MAX_SYMBOLS) break;
  }

  return out;
}

/** Parse declarations from every known source file into a name-indexed map. */
export function indexWorkspaceSymbols(
  files: WorkspaceFile[],
  overrides: WorkspaceFile[] = [],
): Map<string, WorkspaceSymbol[]> {
  const contents = new Map(files.map((file) => [file.path, file]));
  for (const file of overrides) contents.set(file.path, file);

  const index = new Map<string, WorkspaceSymbol[]>();
  for (const file of contents.values()) {
    const language = file.language ?? detectLanguage(file.path, file.content);
    for (const symbol of extractSymbols(language, file.content)) {
      const entries = index.get(symbol.name) ?? [];
      entries.push({ ...symbol, path: file.path });
      index.set(symbol.name, entries);
    }
  }
  return index;
}

/** Prefer a declaration in the current file, then the shallowest path. */
export function findWorkspaceSymbol(
  index: Map<string, WorkspaceSymbol[]>,
  name: string,
  currentPath?: string,
): WorkspaceSymbol | null {
  const candidates = index.get(name);
  if (!candidates?.length) return null;
  return [...candidates].sort((a, b) => {
    const current = Number(b.path === currentPath) - Number(a.path === currentPath);
    if (current) return current;
    const depth = a.path.split("/").length - b.path.split("/").length;
    return depth || a.line - b.line;
  })[0] ?? null;
}

/** Case-insensitive fuzzy filter for go-to-symbol queries. */
export function filterSymbols(symbols: SymbolEntry[], query: string): SymbolEntry[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return symbols;
  return symbols.filter((symbol) => symbol.name.toLowerCase().includes(needle));
}
