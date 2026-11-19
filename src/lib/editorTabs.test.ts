import { describe, expect, it } from "vitest";
import type { EditorTab } from "@/types";
import { applyOpenedTab } from "./editorTabs";

function tab(id: string, content = "saved"): EditorTab {
  return {
    id,
    path: id,
    title: id,
    language: "plaintext",
    content,
    savedContent: "saved",
    modified: 0,
    reloadToken: 0,
    cursorLine: 1,
    cursorColumn: 1,
  };
}

describe("applyOpenedTab", () => {
  it("replaces a clean active tab", () => {
    const result = applyOpenedTab([tab("a.ts")], "a.ts", tab("b.ts"));
    expect(result.tabs.map((item) => item.path)).toEqual(["b.ts"]);
    expect(result.activeTabId).toBe("b.ts");
    expect(result.replacedId).toBe("a.ts");
  });

  it("keeps an edited active tab and adds the new tab", () => {
    const result = applyOpenedTab([tab("a.ts", "edited")], "a.ts", tab("b.ts"));
    expect(result.tabs.map((item) => item.path)).toEqual(["a.ts", "b.ts"]);
    expect(result.activeTabId).toBe("b.ts");
    expect(result.replacedId).toBeNull();
  });

  it("activates an already open file", () => {
    const tabs = [tab("a.ts"), tab("b.ts")];
    const result = applyOpenedTab(tabs, "a.ts", tab("b.ts"));
    expect(result.tabs).toBe(tabs);
    expect(result.activeTabId).toBe("b.ts");
  });
});
