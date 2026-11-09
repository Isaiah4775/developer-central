import { describe, expect, it } from "vitest";
import { EDIT_PROTOCOL, isSafeRelativePath, proposalFromBlock, proposalsIn } from "./edits";

const block = (language: string, code: string) => ({ language, code });

describe("isSafeRelativePath", () => {
  it("accepts project-relative paths", () => {
    expect(isSafeRelativePath("src/App.tsx")).toBe(true);
    expect(isSafeRelativePath("README.md")).toBe(true);
    expect(isSafeRelativePath("a/b/c/d.rs")).toBe(true);
  });

  it("rejects anything that could escape the project", () => {
    expect(isSafeRelativePath("/etc/passwd")).toBe(false);
    expect(isSafeRelativePath("../outside.ts")).toBe(false);
    expect(isSafeRelativePath("src/../../escape.ts")).toBe(false);
    expect(isSafeRelativePath("C:\\Windows\\system.ini")).toBe(false);
    expect(isSafeRelativePath("~/secrets")).toBe(false);
    expect(isSafeRelativePath("src//double.ts")).toBe(false);
    expect(isSafeRelativePath("")).toBe(false);
  });
});

describe("proposalFromBlock", () => {
  it("reads a path and language from the info string", () => {
    expect(proposalFromBlock(block("edit path=src/App.tsx lang=ts", "export {};"), 0)).toEqual({
      id: "edit-0-src/App.tsx",
      path: "src/App.tsx",
      language: "ts",
      content: "export {};",
    });
  });

  it("accepts quoted paths and a bare path without path=", () => {
    expect(proposalFromBlock(block('edit path="src/a b.ts"', "x"), 1)?.path).toBe("src/a b.ts");
    expect(proposalFromBlock(block("edit src/main.rs", "fn main() {}"), 2)?.path).toBe(
      "src/main.rs",
    );
  });

  it("ignores ordinary code blocks and empty proposals", () => {
    expect(proposalFromBlock(block("ts", "const a = 1;"), 0)).toBeNull();
    expect(proposalFromBlock(block("bash", "ls"), 0)).toBeNull();
    expect(proposalFromBlock(block("edit path=src/a.ts", "   "), 0)).toBeNull();
  });

  it("refuses paths outside the project", () => {
    expect(proposalFromBlock(block("edit path=../../etc/passwd", "root"), 0)).toBeNull();
    expect(proposalFromBlock(block("edit path=/etc/hosts", "root"), 0)).toBeNull();
  });
});

describe("proposalsIn", () => {
  it("extracts every edit block in order", () => {
    const reply = [
      "Two files change.",
      "",
      "```edit path=src/a.ts",
      "export const a = 1;",
      "```",
      "",
      "Then the config:",
      "",
      "```edit path=config/b.json",
      "{}",
      "```",
      "",
      "```ts",
      "// just an example",
      "```",
    ].join("\n");

    expect(proposalsIn(reply).map((proposal) => proposal.path)).toEqual([
      "src/a.ts",
      "config/b.json",
    ]);
  });

  it("ignores a reply with no edits", () => {
    expect(proposalsIn("Just prose and `inline code`.")).toEqual([]);
  });
});

describe("EDIT_PROTOCOL", () => {
  it("shows a block shape the parser accepts", () => {
    expect(EDIT_PROTOCOL).toContain("```edit path=");
    expect(EDIT_PROTOCOL).toContain("complete new contents");
    // The protocol's own example is a valid proposal, so a reply that copies it
    // is parseable rather than silently ignored.
    const documented = proposalsIn(EDIT_PROTOCOL);
    expect(documented.map((proposal) => proposal.path)).toEqual(["relative/path/to/file.ts"]);

    const withOneMore = proposalsIn(`${EDIT_PROTOCOL}\n\n\`\`\`edit path=src/x.ts\nx\n\`\`\``);
    expect(withOneMore).toHaveLength(documented.length + 1);
  });
});
