/**
 * CodeMirror language support for every language the editor detects.
 *
 * The id → grammar mapping lives in `@/lib/languages`; this module is the only
 * one that imports CodeMirror grammar packages, so the editor bundle stays out
 * of the shell chunk. Stream languages (C-family, Go, Ruby, …) are syntax
 * highlighting only — diagnostics come from the project's typecheck command.
 */
import type { Extension } from "@codemirror/state";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { yaml } from "@codemirror/lang-yaml";
import { StreamLanguage } from "@codemirror/language";
import { c, cpp, java, csharp, kotlin, dart } from "@codemirror/legacy-modes/mode/clike";
import { go } from "@codemirror/legacy-modes/mode/go";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { standardSQL } from "@codemirror/legacy-modes/mode/sql";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { perl } from "@codemirror/legacy-modes/mode/perl";
import { groovy } from "@codemirror/legacy-modes/mode/groovy";
import { haskell } from "@codemirror/legacy-modes/mode/haskell";
import { erlang } from "@codemirror/legacy-modes/mode/erlang";
import { cmake } from "@codemirror/legacy-modes/mode/cmake";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { spreadsheet } from "@codemirror/legacy-modes/mode/spreadsheet";
import { languageDefinition, type GrammarId } from "@/lib/languages";

const GRAMMARS: Record<GrammarId, () => Extension> = {
  javascript: () => javascript({ jsx: true }),
  typescript: () => javascript({ jsx: true, typescript: true }),
  json: () => json(),
  html: () => html({ autoCloseTags: true }),
  css: () => css(),
  markdown: () => markdown(),
  python: () => python(),
  rust: () => rust(),
  yaml: () => yaml(),
  toml: () => StreamLanguage.define(toml),
  shell: () => StreamLanguage.define(shell),
  powershell: () => StreamLanguage.define(powerShell),
  c: () => StreamLanguage.define(c),
  cpp: () => StreamLanguage.define(cpp),
  java: () => StreamLanguage.define(java),
  csharp: () => StreamLanguage.define(csharp),
  kotlin: () => StreamLanguage.define(kotlin),
  groovy: () => StreamLanguage.define(groovy),
  go: () => StreamLanguage.define(go),
  ruby: () => StreamLanguage.define(ruby),
  sql: () => StreamLanguage.define(standardSQL),
  swift: () => StreamLanguage.define(swift),
  lua: () => StreamLanguage.define(lua),
  perl: () => StreamLanguage.define(perl),
  haskell: () => StreamLanguage.define(haskell),
  erlang: () => StreamLanguage.define(erlang),
  dart: () => StreamLanguage.define(dart),
  cmake: () => StreamLanguage.define(cmake),
  dockerfile: () => StreamLanguage.define(dockerFile),
  diff: () => StreamLanguage.define(diff),
  csv: () => StreamLanguage.define(spreadsheet),
};

export function languageExtension(id: string): Extension | null {
  const grammar = languageDefinition(id)?.grammar;
  return grammar ? GRAMMARS[grammar]() : null;
}
