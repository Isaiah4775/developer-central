import type { EditorState } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";

/**
 * Undo history, selection and scroll live per tab. Caching the EditorState keeps
 * all three intact while switching tabs; scroll is tracked separately because
 * CodeMirror stores it in the view, not the state.
 *
 * Both caches are bounded (least-recently-used eviction) so a workspace with
 * hundreds of open files cannot grow editor history without limit.
 */

export const MAX_CACHED_TABS = 50;

/** Minimal LRU store: insertion-ordered, `get` refreshes recency. */
class LruCache<V> {
  private readonly map = new Map<string, V>();

  get(key: string): V | undefined {
    const value = this.map.get(key);
    if (value !== undefined) {
      this.map.delete(key);
      this.map.set(key, value);
    }
    return value;
  }

  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > MAX_CACHED_TABS) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

const stateCache = new LruCache<EditorState>();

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

const scrollMemory = new LruCache<ScrollPosition>();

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

/** Place the cursor at a 1-based line/column and scroll it into view. */
export function revealLine(view: EditorView, lineNumber: number, column = 1): void {
  const line = view.state.doc.line(Math.min(Math.max(lineNumber, 1), view.state.doc.lines));
  const anchor = Math.min(line.from + Math.max(column - 1, 0), line.to);
  view.dispatch({ selection: { anchor }, scrollIntoView: true });
  view.focus();
}

/**
 * Replace the visible buffer's text as one undoable edit (used by formatting).
 * Returns false when no editor is mounted so callers can fall back to a rebuild.
 */
export function applyDocumentText(content: string): boolean {
  if (!activeView) return false;
  const current = activeView.state.doc.toString();
  if (current === content) return true;
  activeView.dispatch({
    changes: { from: 0, to: activeView.state.doc.length, insert: content },
  });
  return true;
}
