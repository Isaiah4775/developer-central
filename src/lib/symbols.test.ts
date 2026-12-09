import { describe, expect, it } from "vitest";
import {
  extractSymbols,
  filterSymbols,
  findWorkspaceSymbol,
  indexWorkspaceSymbols,
} from "./symbols";

const names = (language: string, source: string) =>
  extractSymbols(language, source).map((symbol) => `${symbol.kind}:${symbol.name}`);

describe("extractSymbols", () => {
  it("finds TypeScript declarations", () => {
    const source = [
      "export interface Settings { a: number }",
      "export type Mode = 'a' | 'b';",
      "export const helper = (x: number) => x * 2;",
      "export default class Store {}",
      "export async function load() {}",
      "",
    ].join("\n");
    const found = names("typescript", source);
    expect(found).toContain("interface:Settings");
    expect(found).toContain("type:Mode");
    expect(found).toContain("const:helper");
    expect(found).toContain("class:Store");
    expect(found).toContain("function:load");
  });

  describe("workspace symbol index", () => {
    it("finds declarations across files and respects open-file overrides", () => {
      const files = [
        { path: "src/implementation.ts", content: "export function renderPage() {}" },
        { path: "src/use.ts", content: "renderPage();" },
        { path: "src/model.py", content: "class Account:\n    pass" },
      ];
      const index = indexWorkspaceSymbols(files);
      expect(findWorkspaceSymbol(index, "renderPage", "src/use.ts")).toMatchObject({
        path: "src/implementation.ts",
        line: 1,
        kind: "function",
      });
      expect(findWorkspaceSymbol(index, "Account")).toMatchObject({
        path: "src/model.py",
        kind: "class",
      });

      const updated = indexWorkspaceSymbols(files, [
        {
          path: "src/implementation.ts",
          language: "typescript",
          content: "\nexport function renderPage() {}",
        },
      ]);
      expect(findWorkspaceSymbol(updated, "renderPage")?.line).toBe(2);
    });
  });

  it("finds Rust items including impl blocks", () => {
    const source = [
      "pub struct AppState {",
      "pub enum Mode { A, B }",
      "pub trait Runnable {",
      "impl AppState {",
      "pub fn new() -> Self {",
      "",
    ].join("\n");
    const found = names("rust", source);
    expect(found).toContain("struct:AppState");
    expect(found).toContain("enum:Mode");
    expect(found).toContain("trait:Runnable");
    expect(found).toContain("function:new");
  });

  it("finds Python defs and classes", () => {
    const found = names("python", "class Service:\n    def run(self):\n");
    expect(found).toContain("class:Service");
    expect(found).toContain("function:run");
  });

  it("finds CSS class selectors including hyphenated names", () => {
    expect(names("css", ".icon-button:hover, .icon-button-primary { color: red; }\n")).toEqual([
      "class:icon-button",
      "class:icon-button-primary",
    ]);
  });

  it("uses markdown headings as the outline", () => {
    const found = names("markdown", "# Title\n\n## Section\ntext\n### Sub\n");
    expect(found).toEqual(["heading:Title", "heading:Section", "section:Sub"]);
  });

  it("ignores symbols inside comments", () => {
    expect(names("typescript", "// function fake() {}\nfunction real() {}\n")).toEqual([
      "function:real",
    ]);
    expect(names("typescript", "/**\n * function fake() {}\n */\nclass Real {}\n")).toEqual([
      "class:Real",
    ]);
    expect(names("python", "# def fake():\ndef real():\n")).toEqual(["function:real"]);
    expect(names("shell", "# fake() {\nreal() {\n")).toEqual(["function:real"]);
  });

  it("still sees Rust attributes and C preprocessor lines", () => {
    const found = names("rust", "#[derive(Debug)]\npub struct Point {\n");
    expect(found).toEqual(["struct:Point"]);
  });

  it("labels Rust impl blocks as impl", () => {
    expect(names("rust", "impl Display for Point {\n")).toEqual(["impl:Display"]);
  });

  it("reports 1-based line and column", () => {
    const [symbol] = extractSymbols("go", "\n\nfunc main() {}\n");
    expect(symbol.line).toBe(3);
    expect(symbol.column).toBe(6);
  });

  it("returns nothing for unsupported languages", () => {
    expect(extractSymbols("plaintext", "hello")).toEqual([]);
    expect(extractSymbols("csv", "a,b")).toEqual([]);
  });

  it("filters case-insensitively", () => {
    const symbols = extractSymbols("go", "func LoadConfig() {}\nfunc save() {}\n");
    expect(filterSymbols(symbols, "load").map((s) => s.name)).toEqual(["LoadConfig"]);
    expect(filterSymbols(symbols, "")).toHaveLength(2);
  });
});
