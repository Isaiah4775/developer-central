import { describe, expect, it } from "vitest";
import {
  isDeclaration,
  isValidIdentifier,
  pickDefinition,
  wordAt,
  wordOccurrences,
} from "./navigation";
import type { ContentHit } from "@/types";

const hit = (path: string, line: number, text: string): ContentHit => ({ path, line, text });

describe("wordAt", () => {
  const text = "const value = compute(1);";

  it("returns the identifier under the cursor", () => {
    expect(wordAt(text, 1, 7)).toBe("value");
    expect(wordAt(text, 1, 15)).toBe("compute");
  });

  it("accepts a caret directly before the first character", () => {
    expect(wordAt(text, 1, 7)).toBe("value");
    expect(wordAt("compute(1)", 1, 8)).toBe("compute");
  });

  it("returns null on whitespace, punctuation and unknown lines", () => {
    expect(wordAt(text, 1, 6)).toBeNull();
    expect(wordAt(text, 1, 13)).toBeNull();
    expect(wordAt(text, 9, 1)).toBeNull();
  });

  it("keeps quoted values together when they contain punctuation", () => {
    const line = 'const icon = "@/components/icon-button";';
    expect(wordAt(line, 1, line.indexOf("icon-button") + 4)).toBe("@/components/icon-button");
  });

  it("ignores escaped quotes when finding a quoted value", () => {
    const line = String.raw`const label = "say \"icon-button\"";`;
    expect(wordAt(line, 1, line.indexOf("icon-button") + 3)).toBe(String.raw`say \"icon-button\"`);
  });
});

describe("isDeclaration", () => {
  it("recognises declarations per language", () => {
    expect(isDeclaration("typescript", "export function loadAll() {", "loadAll")).toBe(true);
    expect(isDeclaration("typescript", "  const total = compute();", "total")).toBe(true);
    expect(isDeclaration("rust", "pub fn run() -> Result<()> {", "run")).toBe(true);
    expect(isDeclaration("python", "    def render(self):", "render")).toBe(true);
    expect(isDeclaration("go", "func Serve() {", "Serve")).toBe(true);
  });

  it("rejects usages and other names", () => {
    expect(isDeclaration("typescript", "  const total = other();", "other")).toBe(false);
    expect(isDeclaration("typescript", "loadAll();", "loadAll")).toBe(false);
    expect(isDeclaration("markdown", "# loadAll", "loadAll")).toBe(false);
  });
});

describe("pickDefinition", () => {
  const name = "loadAll";
  const language = "typescript";
  const hits = [
    hit("src/app/deep/use.ts", 12, "  loadAll();"),
    hit("src/app/deep/impl.ts", 3, "export function loadAll() {"),
    hit("src/current.ts", 9, "export function loadAll() {"),
  ];

  it("prefers a declaration over a usage", () => {
    expect(pickDefinition(hits, name, language)?.path).toBe("src/current.ts");
  });

  it("prefers the file already open", () => {
    expect(pickDefinition(hits, name, language, "src/app/deep/impl.ts")?.path).toBe(
      "src/app/deep/impl.ts",
    );
  });

  it("returns null when nothing declares the name", () => {
    expect(pickDefinition([hit("a.ts", 1, "loadAll();")], name, language)).toBeNull();
  });

  it("finds a CSS class definition from a TypeScript string", () => {
    const definition = pickDefinition(
      [
        hit("src/Button.tsx", 1, 'const name = "icon-button";'),
        hit("src/button.css", 2, ".icon-button:hover {"),
      ],
      "icon-button",
      "typescript",
    );
    expect(definition?.path).toBe("src/button.css");
  });
});

describe("wordOccurrences", () => {
  it("matches whole words only", () => {
    const text = "count counter count2 count";
    expect(wordOccurrences(text, "count")).toEqual([
      { from: 0, to: 5 },
      { from: 21, to: 26 },
    ]);
  });

  it("handles regex-special names and empty input", () => {
    expect(wordOccurrences("a $x $xyz $x", "$x")).toEqual([
      { from: 2, to: 4 },
      { from: 10, to: 12 },
    ]);
    expect(wordOccurrences("anything", "")).toEqual([]);
  });

  it("matches complete quoted values without matching larger hyphenated names", () => {
    const text = '"icon-button" "icon-button-large" "icon-button"';
    expect(wordOccurrences(text, "icon-button")).toEqual([
      { from: 1, to: 12 },
      { from: 35, to: 46 },
    ]);
  });
});

describe("isValidIdentifier", () => {
  it("accepts identifiers and rejects everything else", () => {
    expect(isValidIdentifier("snake_case")).toBe(true);
    expect(isValidIdentifier("$dollar1")).toBe(true);
    expect(isValidIdentifier("1abc")).toBe(false);
    expect(isValidIdentifier("two words")).toBe(false);
    expect(isValidIdentifier("")).toBe(false);
  });
});
