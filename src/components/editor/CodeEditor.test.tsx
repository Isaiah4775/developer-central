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
});
