import { describe, expect, it } from "vitest";
import { normalizeProjectPath } from "@/lib/paths";

describe("normalizeProjectPath", () => {
  it("joins relative segments", () => {
    expect(normalizeProjectPath("", "src")).toBe("src");
    expect(normalizeProjectPath("src", "components")).toBe("src/components");
  });

  it("clamps parent traversal at the project root", () => {
    expect(normalizeProjectPath("", "..")).toBe("");
    expect(normalizeProjectPath("src", "../../..")).toBe("");
    expect(normalizeProjectPath("a/b", "../../x")).toBe("x");
  });

  it("resolves siblings and ignores redundant segments", () => {
    expect(normalizeProjectPath("a/b", "../c")).toBe("a/c");
    expect(normalizeProjectPath("./a", "./b/")).toBe("a/b");
    expect(normalizeProjectPath("", "/")).toBe("");
  });
});
