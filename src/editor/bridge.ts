import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/**
 * Undo history, selection and scroll live per tab. Caching the EditorState keeps
 * all three intact while switching tabs; scroll is tracked separately because
 * CodeMirror stores it in the view, not the state.
 */
const stateCache = new Map<string, EditorState>();

export const editorStateCache = {
  get(tabId: string): EditorState | undefined {
    return stateCache.get(tabId);
  },
  set(tabId: string, state: EditorState): void {
    stateCache.set(tabId, state);
  },
  delete(tabId: string): void {
    stateCache.delete(tabId);
  },
  clear(): void {
    stateCache.clear();
  },
};

export interface ScrollPosition {
  top: number;
  left: number;
}

const scrollMemory = new Map<string, ScrollPosition>();

export const editorScrollMemory = {
  get(tabId: string): ScrollPosition | undefined {
    return scrollMemory.get(tabId);
  },
  set(tabId: string, position: ScrollPosition): void {
    scrollMemory.set(tabId, position);
  },
  delete(tabId: string): void {
    scrollMemory.delete(tabId);
  },
  clear(): void {
    scrollMemory.clear();
  },
};

/** Drop every per-tab artefact, e.g. when a different project is opened. */
export function clearEditorMemory(): void {
  stateCache.clear();
  scrollMemory.clear();
}

/** The active CodeMirror view, for commands that need to act on the editor. */
let activeView: EditorView | null = null;

export function setActiveEditorView(view: EditorView | null): void {
  activeView = view;
}

export function getActiveEditorView(): EditorView | null {
  return activeView;
}
