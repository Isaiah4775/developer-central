/**
 * Language metadata: detection, labels, and the grouping keys the editor uses
 * for syntax, symbol and keyword support.
 *
 * Kept free of CodeMirror imports so anything that only needs the language id
 * (state, search, tabs) does not pull the editor bundle into the initial chunk.
 * `grammar` is resolved by `@/editor/languageExtensions`, `symbols` by
 * `@/lib/symbols` and `keywords` by `@/editor/completions`, so adding a language
 * is one table entry plus (for a new grammar) one factory.
 */

/** Grammar factories implemented in `@/editor/languageExtensions`. */
export type GrammarId =
  | "javascript"
  | "typescript"
  | "json"
  | "html"
  | "css"
  | "markdown"
  | "python"
  | "rust"
  | "yaml"
  | "toml"
  | "shell"
  | "powershell"
  | "c"
  | "cpp"
  | "java"
  | "csharp"
  | "kotlin"
  | "groovy"
  | "go"
  | "ruby"
  | "sql"
  | "swift"
  | "lua"
  | "perl"
  | "haskell"
  | "erlang"
  | "dart"
  | "cmake"
  | "dockerfile"
  | "diff"
  | "csv";

/** Rule sets in `@/lib/symbols`. */
export type SymbolGroup =
  | "js"
  | "python"
  | "rust"
  | "go"
  | "jvm"
  | "ruby"
  | "shell"
  | "css"
  | "markdown";

/** Keyword lists in `@/editor/completions`. */
export type KeywordGroup =
  | "js"
  | "ts"
  | "python"
  | "rust"
  | "go"
  | "jvm"
  | "c"
  | "ruby"
  | "shell"
  | "sql";

export interface LanguageDefinition {
  id: string;
  label: string;
  extensions?: readonly string[];
  /** Exact lowercase filenames. */
  filenames?: readonly string[];
  /** Lowercase filename prefixes, e.g. `dockerfile.dev`. */
  filenamePrefixes?: readonly string[];
  /** Matched against a `#!` line. */
  shebang?: RegExp;
  grammar?: GrammarId;
  symbols?: SymbolGroup;
  keywords?: readonly KeywordGroup[];
  /** `#` starts a comment, so `#` lines are not symbol declarations. */
  hashComments?: true;
}

export const LANGUAGES: readonly LanguageDefinition[] = [
  {
    id: "javascript",
    label: "JavaScript",
    extensions: ["js", "jsx", "mjs", "cjs"],
    shebang: /node\s*$/,
    grammar: "javascript",
    symbols: "js",
    keywords: ["js"],
  },
  {
    id: "typescript",
    label: "TypeScript",
    extensions: ["ts", "tsx"],
    grammar: "typescript",
    symbols: "js",
    keywords: ["js", "ts"],
  },
  { id: "json", label: "JSON", extensions: ["json", "jsonc", "json5"], grammar: "json" },
  { id: "html", label: "HTML", extensions: ["html", "htm", "vue", "svelte"], grammar: "html" },
  { id: "css", label: "CSS", extensions: ["css", "scss", "less"], grammar: "css", symbols: "css" },
  {
    id: "markdown",
    label: "Markdown",
    extensions: ["md", "markdown", "mdx"],
    grammar: "markdown",
    symbols: "markdown",
  },
  {
    id: "python",
    label: "Python",
    extensions: ["py", "pyi"],
    shebang: /python3?\s*$/,
    grammar: "python",
    symbols: "python",
    keywords: ["python"],
    hashComments: true,
  },
  {
    id: "rust",
    label: "Rust",
    extensions: ["rs"],
    grammar: "rust",
    symbols: "rust",
    keywords: ["rust"],
  },
  { id: "yaml", label: "YAML", extensions: ["yml", "yaml"], grammar: "yaml", hashComments: true },
  { id: "toml", label: "TOML", extensions: ["toml", "lock"], grammar: "toml", hashComments: true },
  {
    id: "shell",
    label: "Shell",
    extensions: ["sh", "bash", "zsh", "ksh", "bat", "cmd"],
    filenames: ["makefile", "gnumakefile"],
    shebang: /(bash|sh|zsh|dash)\s*$/,
    grammar: "shell",
    symbols: "shell",
    keywords: ["shell"],
    hashComments: true,
  },
  {
    id: "powershell",
    label: "PowerShell",
    extensions: ["ps1", "psm1", "pwsh"],
    grammar: "powershell",
    symbols: "shell",
    keywords: ["shell"],
    hashComments: true,
  },
  { id: "c", label: "C", extensions: ["c", "h"], grammar: "c", keywords: ["c"] },
  {
    id: "cpp",
    label: "C++",
    extensions: ["cc", "cpp", "cxx", "hpp", "hh", "hxx"],
    grammar: "cpp",
    keywords: ["c"],
  },
  { id: "java", label: "Java", extensions: ["java"], grammar: "java", symbols: "jvm", keywords: ["jvm"] },
  { id: "csharp", label: "C#", extensions: ["cs"], grammar: "csharp", symbols: "jvm", keywords: ["jvm"] },
  {
    id: "kotlin",
    label: "Kotlin",
    extensions: ["kt", "kts"],
    grammar: "kotlin",
    symbols: "jvm",
    keywords: ["jvm"],
  },
  // Scala and Dart share the JVM symbol patterns but have no keyword list yet.
  { id: "scala", label: "Scala", extensions: ["scala"], symbols: "jvm" },
  { id: "groovy", label: "Groovy", extensions: ["groovy", "gradle"], grammar: "groovy" },
  { id: "go", label: "Go", extensions: ["go"], grammar: "go", symbols: "go", keywords: ["go"] },
  {
    id: "ruby",
    label: "Ruby",
    extensions: ["rb", "rake", "gemspec"],
    shebang: /ruby\s*$/,
    grammar: "ruby",
    symbols: "ruby",
    keywords: ["ruby"],
    hashComments: true,
  },
  { id: "sql", label: "SQL", extensions: ["sql"], grammar: "sql", keywords: ["sql"] },
  { id: "swift", label: "Swift", extensions: ["swift"], grammar: "swift" },
  { id: "lua", label: "Lua", extensions: ["lua"], grammar: "lua" },
  {
    id: "perl",
    label: "Perl",
    extensions: ["pl", "pm"],
    shebang: /perl\s*$/,
    grammar: "perl",
    hashComments: true,
  },
  { id: "r", label: "R", extensions: ["r"] },
  { id: "haskell", label: "Haskell", extensions: ["hs", "lhs"], grammar: "haskell" },
  { id: "erlang", label: "Erlang", extensions: ["erl", "hrl"], grammar: "erlang" },
  { id: "dart", label: "Dart", extensions: ["dart"], grammar: "dart", symbols: "jvm" },
  {
    id: "cmake",
    label: "CMake",
    extensions: ["cmake"],
    filenames: ["cmakelists.txt"],
    grammar: "cmake",
    hashComments: true,
  },
  {
    id: "dockerfile",
    label: "Dockerfile",
    filenamePrefixes: ["dockerfile"],
    grammar: "dockerfile",
    hashComments: true,
  },
  { id: "diff", label: "Diff", extensions: ["diff", "patch"], grammar: "diff" },
  { id: "csv", label: "CSV", extensions: ["csv", "tsv"], grammar: "csv" },
  {
    id: "plaintext",
    label: "Plain text",
    extensions: ["txt", "log", "gitignore", "ini", "cfg", "env"],
    filenames: [".gitignore", ".env"],
  },
];

const BY_ID = new Map(LANGUAGES.map((language) => [language.id, language]));
const BY_FILENAME = new Map<string, string>();
const BY_EXTENSION = new Map<string, string>();
const PREFIXES: [string, string][] = [];

for (const language of LANGUAGES) {
  for (const name of language.filenames ?? []) BY_FILENAME.set(name, language.id);
  for (const extension of language.extensions ?? []) BY_EXTENSION.set(extension, language.id);
  for (const prefix of language.filenamePrefixes ?? []) PREFIXES.push([prefix, language.id]);
}

export function languageDefinition(id: string): LanguageDefinition | undefined {
  return BY_ID.get(id);
}

export function detectLanguage(path: string, content?: string): string {
  const name = path.split("/").pop() ?? path;
  const lower = name.toLowerCase();

  const byName = BY_FILENAME.get(lower);
  if (byName) return byName;
  for (const [prefix, id] of PREFIXES) {
    if (lower.startsWith(prefix)) return id;
  }

  const dot = lower.lastIndexOf(".");
  const byExtension = BY_EXTENSION.get(dot >= 0 ? lower.slice(dot + 1) : "");
  if (byExtension) return byExtension;

  if (content !== undefined) {
    const firstLine = content.split("\n", 1)[0] ?? "";
    if (firstLine.startsWith("#!")) {
      for (const language of LANGUAGES) {
        if (language.shebang?.test(firstLine)) return language.id;
      }
    }
  }

  return "plaintext";
}

export function languageLabel(id: string): string {
  return BY_ID.get(id)?.label ?? id;
}
