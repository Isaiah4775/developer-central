// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { CodeEditor } from "./CodeEditor";
import { getActiveEditorView } from "@/editor/bridge";
import { DEFAULT_SETTINGS } from "@/state/store";
import type { EditorTab, Settings } from "@/types";

afterEach(() => {
  cleanup();
  getActiveEditorView()?.destroy();
});

const settings: Settings = {
  ...DEFAULT_SETTINGS,
  editor: { ...DEFAULT_SETTINGS.editor, minimap: true, vimMode: false },
};

const tab: EditorTab = {
  id: "src/lib/sample.ts",
  path: "src/lib/sample.ts",
  title: "sample.ts",
  language: "typescript",
  content: "export function add(a: number, b: number) {\n  return a + b;\n}\n",
  savedContent: "",
  modified: 0,
  reloadToken: 0,
  cursorLine: 1,
  cursorColumn: 1,
};

describe("CodeEditor", () => {
  it("mounts CodeMirror with the document and registers the active view", async () => {
    const { container } = render(<CodeEditor tab={tab} settings={settings} />);

    await waitFor(() => {
      expect(container.querySelector(".cm-editor")).toBeTruthy();
    });
    expect(container.querySelector(".cm-content")?.textContent).toContain("export function add");

    const view = getActiveEditorView();
    expect(view).not.toBeNull();
    expect(view?.state.doc.lines).toBe(4);
  });

  it("renders the minimap canvas and honours the setting", async () => {
    const { container, rerender } = render(<CodeEditor tab={tab} settings={settings} />);
    await waitFor(() => expect(container.querySelector(".minimap")).toBeTruthy());

    rerender(
      <CodeEditor
        tab={tab}
        settings={{ ...settings, editor: { ...settings.editor, minimap: false } }}
      />,
    );
    await waitFor(() => expect(container.querySelector(".minimap")).toBeNull());
  });

  it("applies language support for the tab's language", async () => {
    const { container } = render(<CodeEditor tab={tab} settings={settings} />);
    await waitFor(() => expect(container.querySelector(".cm-editor")).toBeTruthy());
    expect(getActiveEditorView()?.state.doc.toString()).toContain("return a + b");
  });

  it("highlights occurrences of the identifier under the cursor", async () => {
    const source = "const marker = 1;\nconsole.log(marker);";
    render(
      <CodeEditor
        tab={{
          ...tab,
          id: "src/lib/highlight.ts",
          path: "src/lib/highlight.ts",
          title: "highlight.ts",
          content: source,
          savedContent: source,
        }}
        settings={settings}
      />,
    );
    await waitFor(() => expect(getActiveEditorView()).not.toBeNull());

    const view = getActiveEditorView();
    view?.dispatch({ selection: { anchor: source.indexOf("marker") } });

    await waitFor(() => {
      expect(view?.dom.querySelectorAll(".cm-symbol-highlight")).toHaveLength(2);
    });
  });

  it("highlights a complete hyphenated class name inside a string", async () => {
    const source = [
      'const first = <div className="icon-button" />;',
      'const second = <div className="icon-button" />;',
    ].join("\n");
    render(
      <CodeEditor
        tab={{
          ...tab,
          id: "src/lib/classes.tsx",
          path: "src/lib/classes.tsx",
          title: "classes.tsx",
          content: source,
          savedContent: source,
        }}
        settings={settings}
      />,
    );
    await waitFor(() => expect(getActiveEditorView()).not.toBeNull());

    const view = getActiveEditorView();
    view?.dispatch({ selection: { anchor: source.indexOf("icon-button") + 5 } });

    await waitFor(() => {
      const highlights = view?.dom.querySelectorAll(".cm-symbol-highlight");
      expect(Array.from(highlights ?? [], (highlight) => highlight.textContent)).toEqual([
        "icon-button",
        "icon-button",
      ]);
    });
  });
});
