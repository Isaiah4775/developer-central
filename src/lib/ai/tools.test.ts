import { describe, expect, it } from "vitest";
import { classifyCommand, clipOutput, parseToolTurn, toolTitle } from "./tools";

const fence = (json: string): string => `Here is my plan.\n\n\`\`\`tool\n${json}\n\`\`\``;

describe("parseToolTurn", () => {
  it("reads a valid call", () => {
    const { calls, errors } = parseToolTurn(
      fence('{"tool":"read_file","path":"src/App.tsx"}'),
    );
    expect(errors).toEqual([]);
    expect(calls).toEqual([{ id: "tool-1", tool: "read_file", path: "src/App.tsx" }]);
  });

  it("keeps the contents of a write whole", () => {
    const content = "export const a = 1;\n";
    const { calls } = parseToolTurn(
      fence(JSON.stringify({ tool: "write_file", path: "src/a.ts", content })),
    );
    expect(calls[0].content).toBe(content);
  });

  it("accepts an empty new file", () => {
    const { calls, errors } = parseToolTurn(
      fence('{"tool":"write_file","path":"src/empty.ts","content":""}'),
    );
    expect(errors).toEqual([]);
    expect(calls[0].content).toBe("");
  });

  it("explains invalid JSON instead of throwing", () => {
    const { calls, errors } = parseToolTurn("```tool\n{not json}\n```");
    expect(calls).toEqual([]);
    expect(errors[0]).toContain("valid JSON");
  });

  it("rejects an unknown tool and a path that leaves the project", () => {
    const unknown = parseToolTurn(fence('{"tool":"shell","command":"ls"}'));
    expect(unknown.calls).toEqual([]);
    expect(unknown.errors[0]).toContain("unknown tool");

    const escape = parseToolTurn(fence('{"tool":"read_file","path":"../secrets.env"}'));
    expect(escape.calls).toEqual([]);
    expect(escape.errors[0]).toContain("project-relative");
  });

  it("requires the arguments each tool needs", () => {
    expect(parseToolTurn(fence('{"tool":"write_file","path":"a.ts"}')).errors[0]).toContain(
      "content",
    );
    expect(parseToolTurn(fence('{"tool":"search"}')).errors[0]).toContain("query");
    expect(parseToolTurn(fence('{"tool":"run"}')).errors[0]).toContain("command");
  });

  it("ignores ordinary code blocks", () => {
    const { calls, errors } = parseToolTurn("```ts\nconst a = 1;\n```");
    expect(calls).toEqual([]);
    expect(errors).toEqual([]);
  });
});

describe("toolTitle", () => {
  it("describes a call in the user's terms", () => {
    expect(toolTitle({ id: "1", tool: "run", command: "npm test" })).toBe("Running npm test");
    expect(toolTitle({ id: "2", tool: "write_file", path: "src/a.ts" })).toBe("Editing src/a.ts");
  });
});

describe("classifyCommand", () => {
  it("allows tests and builds without asking", () => {
    expect(classifyCommand("npm test")).toBe("safe");
    expect(classifyCommand("npm run build")).toBe("safe");
    expect(classifyCommand("cargo test")).toBe("safe");
    expect(classifyCommand("git status")).toBe("safe");
  });

  it("asks before anything that can change files", () => {
    expect(classifyCommand("rm -rf src")).toBe("confirm");
    expect(classifyCommand("npm install react")).toBe("confirm");
    expect(classifyCommand("npm run deploy")).toBe("confirm");
    expect(classifyCommand("git reset --hard")).toBe("confirm");
    expect(classifyCommand("node script.js")).toBe("confirm");
  });
});

describe("clipOutput", () => {
  it("marks truncation instead of silently shortening", () => {
    expect(clipOutput("x".repeat(50), 20)).toContain("truncated 30 characters");
  });
});
