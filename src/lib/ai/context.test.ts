import { describe, expect, it } from "vitest";
import {
  assembleContext,
  CONTEXT_BUDGET,
  DEFAULT_CONTEXT,
  describeContext,
  rankProjectFiles,
  type ContextOptions,
} from "./context";
import type { EditorTab } from "@/types";

const tab = (path: string, content: string): EditorTab => ({
  id: `tab-${path}`,
  path,
  title: path.split("/").pop() ?? path,
  language: "ts",
  content,
  savedContent: content,
  modified: 1,
  reloadToken: 0,
  cursorLine: 1,
  cursorColumn: 1,
});

const options = (patch: Partial<ContextOptions> = {}): ContextOptions => ({
  ...DEFAULT_CONTEXT,
  ...patch,
});

describe("assembleContext", () => {
  it("returns nothing when no project files or buffers are open", () => {
    const built = assembleContext(options(), [], null, []);
    expect(built.text).toBe("");
    expect(built.attachments).toEqual([]);
    expect(describeContext(built)).toBe("No context");
  });

  it("wraps the active file with its path", () => {
    const file = tab("src/app.ts", "const a = 1;");
    const built = assembleContext(options(), [], file, []);
    expect(built.text).toContain('<file path="src/app.ts">');
    expect(built.text).toContain("const a = 1;");
    expect(built.attachments[0]).toMatchObject({ kind: "file", path: "src/app.ts" });
  });

  it("always includes the active buffer and whole project snapshot", () => {
    const file = tab("src/app.ts", "unsaved code");
    const projectFiles = [
      { path: "src/app.ts", content: "saved code" },
      { path: "src/util.ts", content: "shared helper" },
    ];
    const built = assembleContext(options(), [file], file, projectFiles);
    expect(built.attachments.map((item) => item.kind)).toEqual(["file", "project"]);
    expect(built.text).toContain("unsaved code");
    expect(built.text).toContain("shared helper");
    expect(built.text).not.toContain(">\nsaved code\n</file>");
  });

  it("includes other open tabs only when asked", () => {
    const active = tab("src/app.ts", "a");
    const other = tab("src/util.ts", "b");
    expect(assembleContext(options(), [active, other], active, []).attachments).toHaveLength(1);
    expect(
      assembleContext(options({ openFiles: true }), [active, other], active, []).attachments,
    ).toHaveLength(2);
  });

  it("prioritizes project files over additional open tabs within the budget", () => {
      const projectFiles = Array.from({ length: 5 }, (_, index) => ({
        path: `src/project-${index}.ts`,
        content: "p".repeat(12_000),
      }));
      const otherTab = tab("src/other.ts", "o".repeat(12_000));
      const built = assembleContext(
        options({ openFiles: true }),
        [otherTab],
        null,
        projectFiles,
      );
      expect(built.attachments[0].kind).toBe("project");
      expect(built.attachments.some((attachment) => attachment.path === otherTab.path)).toBe(false);
  });

  it("clips very large files and reports truncation", () => {
    const huge = "x".repeat(20_000);
    const built = assembleContext(options(), [], tab("src/big.ts", huge), []);
    expect(built.truncated).toBe(true);
    expect(built.chars).toBeLessThanOrEqual(CONTEXT_BUDGET);
    expect(describeContext(built)).toContain("truncated");
  });

  it("stops adding sources once the budget is spent", () => {
    const files = Array.from({ length: 10 }, (_, index) =>
      tab(`src/f${index}.ts`, "y".repeat(6_000)),
    );
    const built = assembleContext(
      options({ openFiles: true }),
      files,
      files[0],
      [],
    );
    expect(built.chars).toBeLessThanOrEqual(CONTEXT_BUDGET);
    expect(built.attachments.length).toBeLessThan(files.length);
    expect(built.truncated).toBe(true);
  });

  it("skips empty files", () => {
    const built = assembleContext(options(), [], tab("src/empty.ts", "   "), []);
    expect(built.attachments).toHaveLength(0);
  });
});

describe("describeContext", () => {
  it("summarises sources and token estimate", () => {
    const file = tab("src/app.ts", "a".repeat(4000));
    const built = assembleContext(options(), [], file, []);
    expect(describeContext(built)).toMatch(/^1 source · ~[\d.]+k tokens$/);
  });

  it("ranks project files by query relevance, path names first", () => {
    const files = [
      { path: "src/unrelated.ts", content: "nothing relevant here" },
      { path: "src/git.ts", content: "handles staging" },
      { path: "src/other.ts", content: "mentions git status twice: git git" },
    ];
    const ranked = rankProjectFiles("fix git staging", files);
    // Path hit (weight 4) beats two body hits.
    expect(ranked[0].path).toBe("src/git.ts");
    expect(ranked[2].path).toBe("src/unrelated.ts");
  });

  it("keeps input order without a query or with only stop words", () => {
    const files = [
      { path: "src/b.ts", content: "b" },
      { path: "src/a.ts", content: "a" },
    ];
    expect(rankProjectFiles(null, files)).toEqual(files);
    expect(rankProjectFiles("the and for", files)).toEqual(files);
  });

  it("counts multiple sources", () => {
    const active = tab("src/a.ts", "a");
    const other = tab("src/b.ts", "b");
    const built = assembleContext(options({ openFiles: true }), [active, other], active, []);
    expect(describeContext(built)).toMatch(/^2 sources/);
  });
});
