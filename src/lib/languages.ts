import type { Extension } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { yaml } from "@codemirror/lang-yaml";

export interface LanguageInfo {
  id: string;
  label: string;
}

const BY_EXTENSION: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "typescript",
  json: "json",
  jsonc: "json",
  html: "html",
  htm: "html",
  css: "css",
  scss: "css",
  less: "css",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  py: "python",
  rs: "rust",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  txt: "plaintext",
  log: "plaintext",
  gitignore: "plaintext",
};

const LABELS: Record<string, string> = {
  javascript: "JavaScript",
  typescript: "TypeScript",
  json: "JSON",
  html: "HTML",
  css: "CSS",
  markdown: "Markdown",
  python: "Python",
  rust: "Rust",
  yaml: "YAML",
  toml: "TOML",
  shell: "Shell",
  plaintext: "Plain text",
};

export function detectLanguage(path: string): string {
  const name = path.split("/").pop() ?? path;
  const lower = name.toLowerCase();
  if (lower === ".gitignore" || lower === ".env" || lower.startsWith("dockerfile")) {
    return "plaintext";
  }
  const ext = lower.includes(".") ? lower.split(".").pop() ?? "" : "";
  return BY_EXTENSION[ext] ?? "plaintext";
}

export function languageLabel(id: string): string {
  return LABELS[id] ?? id;
}

/**
 * CodeMirror language support. TypeScript shares the JavaScript parser; TOML and
 * shell fall back to plain text until their packs are added in a later stage.
 */
export function languageExtension(id: string): Extension | null {
  switch (id) {
    case "javascript":
      return javascript({ jsx: true });
    case "typescript":
      return javascript({ jsx: true, typescript: true });
    case "json":
      return json();
    case "html":
      return html();
    case "css":
      return css();
    case "markdown":
      return markdown();
    case "python":
      return python();
    case "rust":
      return rust();
    case "yaml":
      return yaml();
    default:
      return null;
  }
}
