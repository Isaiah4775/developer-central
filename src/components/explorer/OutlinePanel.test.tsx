// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { OutlinePanel } from "./OutlinePanel";
import { useAppStore } from "@/state/store";
import type { EditorTab } from "@/types";

const tab: EditorTab = {
  id: "src/sample.ts",
  path: "src/sample.ts",
  title: "sample.ts",
  language: "typescript",
  content: [
    "export interface Options { strict: boolean }",
    "export function load(options: Options) {",
    "  return options.strict;",
    "}",
  ].join("\n"),
  savedContent: "",
  modified: 0,
  reloadToken: 0,
  cursorLine: 1,
  cursorColumn: 1,
};

afterEach(() => {
  cleanup();
  useAppStore.setState({ tabs: [], activeTabId: null });
});

describe("OutlinePanel", () => {
  it("lists the active file's symbols with their lines", async () => {
    useAppStore.setState({ tabs: [tab], activeTabId: tab.id });
    render(<OutlinePanel />);

    await waitFor(() => expect(screen.getByText("load")).toBeTruthy());
    expect(screen.getByText("Options")).toBeTruthy();
    // The chip counts the symbols in the file.
    expect(screen.getByText("2", { selector: ".chip" })).toBeTruthy();
  });

  it("explains the empty state instead of rendering nothing", async () => {
    useAppStore.setState({ tabs: [], activeTabId: null });
    render(<OutlinePanel />);
    await waitFor(() => expect(screen.getByText("No file open")).toBeTruthy());
  });

  it("does not throw when a symbol is clicked without a mounted editor", async () => {
    useAppStore.setState({ tabs: [tab], activeTabId: tab.id });
    render(<OutlinePanel />);
    await waitFor(() => expect(screen.getByText("load")).toBeTruthy());
    fireEvent.click(screen.getByText("load"));
  });
});
