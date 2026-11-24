import { describe, expect, it, beforeEach } from "vitest";
import type { EditorState } from "@codemirror/state";
import {
  MAX_CACHED_TABS,
  clearEditorMemory,
  editorScrollMemory,
  editorStateCache,
} from "./bridge";

const fakeState = (label: string): EditorState => label as unknown as EditorState;

describe("editor caches", () => {
  beforeEach(() => {
    clearEditorMemory();
  });

  it("round-trips state and scroll per tab", () => {
    editorStateCache.set("a", fakeState("A"));
    editorScrollMemory.set("a", { top: 10, left: 4 });
    expect(editorStateCache.get("a")).toBe(fakeState("A"));
    expect(editorScrollMemory.get("a")).toEqual({ top: 10, left: 4 });
  });

  it("evicts the least-recently-used tab beyond the cap", () => {
    for (let index = 0; index < MAX_CACHED_TABS + 5; index += 1) {
      editorStateCache.set(`tab-${index}`, fakeState(`S${index}`));
    }
    expect(editorStateCache.get("tab-0")).toBeUndefined();
    expect(editorStateCache.get(`tab-${MAX_CACHED_TABS + 4}`)).toBe(
      fakeState(`S${MAX_CACHED_TABS + 4}`),
    );
  });

  it("refreshes recency on read so hot tabs survive", () => {
    editorStateCache.set("hot", fakeState("HOT"));
    for (let index = 0; index < MAX_CACHED_TABS + 2; index += 1) {
      editorStateCache.set(`other-${index}`, fakeState(`O${index}`));
      editorStateCache.get("hot");
    }
    expect(editorStateCache.get("hot")).toBe(fakeState("HOT"));
  });

  it("clears scroll memory with the project", () => {
    editorScrollMemory.set("a", { top: 1, left: 1 });
    clearEditorMemory();
    expect(editorScrollMemory.get("a")).toBeUndefined();
  });
});
