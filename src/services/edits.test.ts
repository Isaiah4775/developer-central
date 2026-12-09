import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorTab } from "@/types";

/**
 * Applying a proposal is the only place an assistant reply reaches disk, so the
 * conflict, create and in-place-tab paths are covered here with a fake bridge.
 */

const flags = vi.hoisted(() => ({ desktop: true }));

const store = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
}));

vi.mock("@/services/backend", () => ({
  get isDesktop() {
    return flags.desktop;
  },
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : String(error)),
  readTextFile: vi.fn(),
  writeTextFile: vi.fn(),
}));

vi.mock("@/state/dialogs", () => ({
  confirmDialog: vi.fn(async () => true),
}));

vi.mock("@/state/store", () => ({
  useAppStore: {
    getState: () => store.state,
    setState: (updater: (state: Record<string, unknown>) => Record<string, unknown>) => {
      store.state = { ...store.state, ...updater(store.state) };
    },
  },
}));

import * as backend from "@/services/backend";
import { confirmDialog } from "@/state/dialogs";
import { applyEdit } from "./edits";

const readTextFile = vi.mocked(backend.readTextFile);
const writeTextFile = vi.mocked(backend.writeTextFile);
const confirm = vi.mocked(confirmDialog);

const tab = (patch: Partial<EditorTab> = {}): EditorTab => ({
  id: "tab-1",
  path: "src/greeting.ts",
  title: "greeting.ts",
  language: "ts",
  content: "old",
  savedContent: "old",
  modified: 1,
  reloadToken: 0,
  cursorLine: 1,
  cursorColumn: 1,
  ...patch,
});

const written = (path: string, modified: number) => ({
  status: "written" as const,
  entry: { name: path.split("/").pop() ?? path, path, isDir: false, size: 12 },
  modified,
});

const openFile = vi.fn(async () => undefined);
const refreshTree = vi.fn(async () => undefined);
const pushOutput = vi.fn();

beforeEach(() => {
  flags.desktop = true;
  readTextFile.mockReset();
  writeTextFile.mockReset();
  confirm.mockReset();
  confirm.mockResolvedValue(true);
  openFile.mockClear();
  refreshTree.mockClear();
  pushOutput.mockClear();
  store.state = {
    project: { name: "demo", path: "/tmp/demo" },
    tabs: [] as EditorTab[],
    activeTabId: null,
    chatFullscreen: false,
    openFile,
    refreshTree,
    pushOutput,
    toast: vi.fn(),
  };
});

describe("applyEdit", () => {
  it("writes with the mtime it read and updates the open tab in place", async () => {
    store.state.tabs = [tab()];
    readTextFile.mockResolvedValue({
      path: "src/greeting.ts",
      content: "old",
      bytes: 3,
      lines: 1,
      modified: 42,
    });
    writeTextFile.mockResolvedValue(written("src/greeting.ts", 77));

    const result = await applyEdit({ path: "src/greeting.ts", content: "new\nlines" });

    expect(writeTextFile).toHaveBeenCalledWith("src/greeting.ts", "new\nlines", 42);
    const tabs = store.state.tabs as EditorTab[];
    expect(tabs[0]).toMatchObject({
      content: "new\nlines",
      savedContent: "new\nlines",
      modified: 77,
      reloadToken: 1,
    });
    expect(openFile).not.toHaveBeenCalled();
    expect(refreshTree).toHaveBeenCalledWith("src");
    expect(pushOutput).toHaveBeenCalledWith("info", "AI edit applied to src/greeting.ts");
    expect(result).toMatchObject({ path: "src/greeting.ts", created: false, lines: 2 });
  });

  it("creates a file that does not exist yet and opens it", async () => {
    readTextFile.mockRejectedValue(new Error("Cannot read file"));
    writeTextFile.mockResolvedValue(written("src/new.ts", 90));

    const result = await applyEdit({ path: "src/new.ts", content: "export {};" });

    expect(writeTextFile).toHaveBeenCalledWith("src/new.ts", "export {};", null);
    expect(openFile).toHaveBeenCalledWith("src/new.ts");
    expect(result.created).toBe(true);
  });

  it("can apply an edit without leaving the current chat view", async () => {
    readTextFile.mockRejectedValue(new Error("Cannot read file"));
    writeTextFile.mockResolvedValue(written("src/new.ts", 90));

    await applyEdit({ path: "src/new.ts", content: "export {};" }, { openAfterApply: false });

    expect(openFile).not.toHaveBeenCalled();
  });

  it("asks before overwriting a file that changed on disk", async () => {
    readTextFile.mockResolvedValue({
      path: "src/greeting.ts",
      content: "old",
      bytes: 3,
      lines: 1,
      modified: 42,
    });
    writeTextFile
      .mockResolvedValueOnce({ status: "conflict", modified: 99 })
      .mockResolvedValueOnce(written("src/greeting.ts", 100));

    await applyEdit({ path: "src/greeting.ts", content: "new" });

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(writeTextFile).toHaveBeenCalledTimes(2);
    expect(writeTextFile).toHaveBeenLastCalledWith("src/greeting.ts", "new", null);
  });

  it("writes nothing when the overwrite is declined", async () => {
    readTextFile.mockResolvedValue({
      path: "src/greeting.ts",
      content: "old",
      bytes: 3,
      lines: 1,
      modified: 42,
    });
    writeTextFile.mockResolvedValueOnce({ status: "conflict", modified: 99 });
    confirm.mockResolvedValue(false);

    await expect(applyEdit({ path: "src/greeting.ts", content: "new" })).rejects.toThrow(
      /newer changes/,
    );
    expect(writeTextFile).toHaveBeenCalledTimes(1);
  });

  it("refuses without a project or without the desktop bridge", async () => {
    store.state.project = null;
    await expect(applyEdit({ path: "src/a.ts", content: "x" })).rejects.toThrow(/Open a project/);
    expect(readTextFile).not.toHaveBeenCalled();

    store.state.project = { name: "demo", path: "/tmp/demo" };
    flags.desktop = false;
    await expect(applyEdit({ path: "src/a.ts", content: "x" })).rejects.toThrow(/desktop app/);
  });
});
