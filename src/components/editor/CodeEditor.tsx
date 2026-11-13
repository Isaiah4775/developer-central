import { useEffect, useRef, type CSSProperties } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, indentOnInput, indentUnit } from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import {
  editorScrollMemory,
  editorStateCache,
  setActiveEditorView,
} from "@/editor/bridge";
import { editorTheme } from "@/editor/theme";
import { languageExtension } from "@/lib/languages";
import { useAppStore } from "@/state/store";
import type { EditorTab, Settings } from "@/types";

const wrapCompartment = new Compartment();
const tabSizeCompartment = new Compartment();

/** Tracks which tab the single CodeMirror instance is showing. */
let activeTabId = "";

function applyLayout(view: EditorView, settings: Settings): void {
  view.dispatch({
    effects: [
      wrapCompartment.reconfigure(settings.editor.wordWrap ? EditorView.lineWrapping : []),
      tabSizeCompartment.reconfigure([
        indentUnit.of(" ".repeat(settings.editor.tabSize)),
        EditorState.tabSize.of(settings.editor.tabSize),
      ]),
    ],
  });
}

function extensionsFor(tab: EditorTab, settings: Settings): Extension[] {
  const language = languageExtension(tab.language);

  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    EditorState.allowMultipleSelections.of(true),
    tabSizeCompartment.of([
      indentUnit.of(" ".repeat(settings.editor.tabSize)),
      EditorState.tabSize.of(settings.editor.tabSize),
    ]),
    wrapCompartment.of(settings.editor.wordWrap ? EditorView.lineWrapping : []),
    search({ top: true }),
    keymap.of([...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
    language ?? [],
    editorTheme,
    EditorView.updateListener.of((update) => {
      const store = useAppStore.getState();
      if (update.docChanged && activeTabId) {
        store.updateTabContent(activeTabId, update.state.doc.toString());
      }
      if ((update.selectionSet || update.docChanged) && activeTabId) {
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        store.setCursor(activeTabId, line.number, head - line.from + 1);
      }
    }),
  ];
}

function createState(tab: EditorTab, settings: Settings): EditorState {
  return EditorState.create({ doc: tab.content, extensions: extensionsFor(tab, settings) });
}

function reportCursor(state: EditorState): void {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  useAppStore.getState().setCursor(activeTabId, line.number, head - line.from + 1);
}

function restoreScroll(view: EditorView, tabId: string): void {
  const saved = editorScrollMemory.get(tabId);
  if (!saved) return;
  view.scrollDOM.scrollTop = saved.top;
  view.scrollDOM.scrollLeft = saved.left;
}

function rememberScroll(view: EditorView, tabId: string): void {
  editorScrollMemory.set(tabId, {
    top: view.scrollDOM.scrollTop,
    left: view.scrollDOM.scrollLeft,
  });
}

interface CodeEditorProps {
  tab: EditorTab;
  settings: Settings;
}

/**
 * One CodeMirror instance shared by every tab. Switching tabs swaps the cached
 * EditorState so undo history, selection and scroll position survive the switch.
 */
export function CodeEditor({ tab, settings }: CodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const latestTab = useRef(tab);
  latestTab.current = tab;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const initial = latestTab.current;
    let state = editorStateCache.get(initial.id);
    if (!state) {
      state = createState(initial, settingsRef.current);
      editorStateCache.set(initial.id, state);
    }

    activeTabId = initial.id;

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    setActiveEditorView(view);
    restoreScroll(view, initial.id);
    reportCursor(view.state);

    return () => {
      rememberScroll(view, activeTabId);
      editorStateCache.set(activeTabId, view.state);
      setActiveEditorView(null);
      view.destroy();
      viewRef.current = null;
    };
    // The view is created once; tab changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    if (tab.id === activeTabId) return;

    rememberScroll(view, activeTabId);
    editorStateCache.set(activeTabId, view.state);
    activeTabId = tab.id;

    const cached = editorStateCache.get(tab.id);
    if (cached) {
      view.setState(cached);
    } else {
      const created = createState(latestTab.current, settingsRef.current);
      editorStateCache.set(tab.id, created);
      view.setState(created);
    }

    applyLayout(view, settingsRef.current);
    restoreScroll(view, tab.id);
    reportCursor(view.state);
    // Opening a file from the explorer must not steal focus from the tree, or
    // its keyboard navigation would hand the next arrow key to the editor.
    if (!document.activeElement?.closest(".tree")) view.focus();
  }, [tab.id]);

  useEffect(() => {
    const view = viewRef.current;
    if (view) applyLayout(view, settings);
  }, [settings.editor.tabSize, settings.editor.wordWrap]);

  // A reload from disk replaces the buffer: rebuild state so undo starts clean.
  const reloadTokenRef = useRef(tab.reloadToken);
  useEffect(() => {
    if (tab.reloadToken === reloadTokenRef.current) return;
    reloadTokenRef.current = tab.reloadToken;

    const view = viewRef.current;
    if (!view) return;

    const created = createState(latestTab.current, settingsRef.current);
    editorStateCache.set(tab.id, created);
    view.setState(created);
    reportCursor(view.state);
  }, [tab.reloadToken, tab.id]);

  const style = {
    "--editor-font-size": `${settings.editor.fontSize}px`,
  } as CSSProperties;

  return <div className="code-host" ref={hostRef} style={style} />;
}
