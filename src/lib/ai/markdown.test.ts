import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "./markdown";

describe("parseMarkdown", () => {
  it("extracts a fenced code block with its language", () => {
    const blocks = parseMarkdown("Intro\n\n```ts\nconst a = 1;\n```\n");
    expect(blocks[0]).toEqual({ kind: "paragraph", text: "Intro" });
    expect(blocks[1]).toEqual({ kind: "code", language: "ts", code: "const a = 1;" });
  });

  it("keeps backticks inside a code fence untouched", () => {
    const blocks = parseMarkdown("```\n```js\n```");
    expect(blocks).toEqual([{ kind: "code", language: "", code: "```js" }]);
  });

  it("closes an unterminated fence at the end of the message", () => {
    const blocks = parseMarkdown("```py\nprint(1)");
    expect(blocks).toEqual([{ kind: "code", language: "py", code: "print(1)" }]);
  });

  it("parses headings, ordered lists and quotes", () => {
    const blocks = parseMarkdown("## Steps\n\n1. first\n2. second\n\n> quoted");
    expect(blocks).toEqual([
      { kind: "heading", level: 2, text: "Steps" },
      { kind: "list", ordered: true, items: ["first", "second"] },
      { kind: "quote", text: "quoted" },
    ]);
  });

  it("parses bullet lists and joins multi-line paragraphs", () => {
    const blocks = parseMarkdown("- one\n- two\n\nline a\nline b");
    expect(blocks).toEqual([
      { kind: "list", ordered: false, items: ["one", "two"] },
      { kind: "paragraph", text: "line a\nline b" },
    ]);
  });
});

describe("parseInline", () => {
  it("splits bold, italic and inline code", () => {
    expect(parseInline("use **bold** and *italic* with `code`")).toEqual([
      { kind: "text", value: "use " },
      { kind: "bold", value: "bold" },
      { kind: "text", value: " and " },
      { kind: "italic", value: "italic" },
      { kind: "text", value: " with " },
      { kind: "code", value: "code" },
    ]);
  });

  it("returns plain text untouched", () => {
    expect(parseInline("nothing special")).toEqual([
      { kind: "text", value: "nothing special" },
    ]);
  });
});
