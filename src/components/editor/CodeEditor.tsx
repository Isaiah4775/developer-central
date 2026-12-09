import { useEffect, useMemo, useRef, type CSSProperties, type MouseEvent as ReactMouseEvent } from "react";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  Decoration,
  ViewPlugin,
  type ViewUpdate,
  crosshairCursor,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  hoverTooltip,
  keymap,
  lineNumbers,
  rectangularSelection,
  scrollPastEnd,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
} from "@codemirror/language";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { autocompletion, closeBrackets } from "@codemirror/autocomplete";
import { lintGutter, lintKeymap, setDiagnostics, forEachDiagnostic } from "@codemirror/lint";
import {
  editorScrollMemory,
  editorStateCache,
  getActiveEditorView,
  revealLine,
  setActiveEditorView,
} from "@/editor/bridge";
import { editorTheme } from "@/editor/theme";
import { languageExtension } from "@/editor/languageExtensions";
import { buildLintDiagnostics } from "@/editor/editorDiagnostics";
import { isDeclaration, wordAt, wordOccurrences } from "@/lib/navigation";
import {
  findWorkspaceSymbol,
  extractSymbols,
  indexWorkspaceSymbols,
  type WorkspaceSymbol,
} from "@/lib/symbols";
import { completionSources } from "@/editor/completions";
import { goToDefinition } from "@/commands/registry";
import { useAppStore } from "@/state/store";
import { useAiStore } from "@/state/aiStore";
import * as backend from "@/services/backend";
import type { EditorTab, Settings } from "@/types";

const wrapCompartment = new Compartment();
const tabSizeCompartment = new Compartment();
const vimCompartment = new Compartment();

/**
 * Vim keybindings are ~120 kB and most people never turn them on, so they load
 * on demand and are cached for the session.
 */
let vimExtension: Extension | null = null;
let vimLoading: Promise<Extension> | null = null;

function loadVim(): Promise<Extension> {
  if (vimExtension) return Promise.resolve(vimExtension);
  vimLoading ??= import("@replit/codemirror-vim").then((module) => {
    vimExtension = module.vim();
    return vimExtension;
  });
  return vimLoading;
}

/** Tracks which tab the single CodeMirror instance is showing. */
let activeTabId = "";

function tabSizeExtensions(settings: Settings): Extension {
  return [
    indentUnit.of(" ".repeat(settings.editor.tabSize)),
    EditorState.tabSize.of(settings.editor.tabSize),
  ];
}

function applyLayout(view: EditorView, settings: Settings): void {
  const vimOn = settings.editor.vimMode;
  view.dispatch({
    effects: [
      wrapCompartment.reconfigure(settings.editor.wordWrap ? EditorView.lineWrapping : []),
      tabSizeCompartment.reconfigure(tabSizeExtensions(settings)),
      // Turned off: drop the extension. Turned on before it finished loading:
      // apply it as soon as the module arrives.
      vimCompartment.reconfigure(vimOn ? vimExtension ?? [] : []),
    ],
  });
  if (vimOn && !vimExtension) {
    void loadVim().then((extension) => {
      if (view !== getActiveEditorView()) return;
      view.dispatch({ effects: vimCompartment.reconfigure(extension) });
    });
  }
}

/**
 * Hover shows the problem under the cursor (from the typecheck lint pipeline)
 * and, when there is none, what the identifier is: its declaration kind or how
 * often it occurs in this file. With no language server there is no type
 * information to show, so it never pretends to have any.
 */
function editorHover(
  language: string,
  path: string,
  workspaceSymbols: { readonly current: Map<string, WorkspaceSymbol[]> },
): Extension {
  return hoverTooltip((view, pos) => {
    const lines: string[] = [];

    forEachDiagnostic(view.state, (diagnostic) => {
      if (pos >= diagnostic.from && pos <= diagnostic.to) {
        lines.push(`${diagnostic.source ?? "Problem"}: ${diagnostic.message}`);
      }
    });

    const line = view.state.doc.lineAt(pos);
    // Word lookup stays on the current line; only the occurrence count needs the
    // whole document, so large files do not pay for it on every hover.
    const word = wordAt(line.text, 1, pos - line.from + 1);
    if (word) {
      const total = wordOccurrences(view.state.doc.toString(), word).length;
      if (isDeclaration(language, line.text, word)) {
        lines.push(`${word} — declaration in ${path}:${line.number}`);
      } else {
        const localDefinition = extractSymbols(language, view.state.doc.toString()).find(
          (symbol) => symbol.name === word,
        );
        const definition = localDefinition
          ? { ...localDefinition, path }
          : findWorkspaceSymbol(workspaceSymbols.current, word, path);
        if (definition) {
          lines.push(
            `${word} — ${definition.kind} in ${definition.path}:${definition.line}`,
          );
        } else {
          lines.push(`${word} — ${total} occurrence${total === 1 ? "" : "s"} in this file`);
        }
      }
    }

    if (lines.length === 0) return null;
    return {
      pos,
      above: true,
      create: () => {
        const dom = document.createElement("div");
        dom.className = "editor-hover";
        dom.textContent = lines.join("\n");
        return { dom };
      },
    };
  });
}

const symbolHighlight = ViewPlugin.fromClass(
  class {
    decorations = Decoration.none;

    constructor(view: EditorView) {
      this.decorations = this.build(view);
    }

    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet) {
        this.decorations = this.build(update.view);
      }
    }

    build(view: EditorView) {
      const { head } = view.state.selection.main;
      const line = view.state.doc.lineAt(head);
      const word = wordAt(line.text, 1, head - line.from + 1);
      if (!word) return Decoration.none;
      return Decoration.set(
        wordOccurrences(view.state.doc.toString(), word).map(({ from, to }) =>
          Decoration.mark({ class: "cm-symbol-highlight" }).range(from, to),
        ),
      );
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

function extensionsFor(
  tab: EditorTab,
  settings: Settings,
  workspaceSymbols: { readonly current: Map<string, WorkspaceSymbol[]> },
): Extension[] {
  const language = languageExtension(tab.language);

  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    rectangularSelection(),
    crosshairCursor(),
    dropCursor(),
    indentOnInput(),
    bracketMatching(),
    scrollPastEnd(),
    autocompletion({ maxRenderedOptions: 8, override: completionSources(tab.language) }),
    closeBrackets(),
    editorHover(tab.language, tab.path, workspaceSymbols),
    symbolHighlight,
    highlightActiveLine(),
    highlightSelectionMatches(),
    EditorState.allowMultipleSelections.of(true),
    tabSizeCompartment.of(tabSizeExtensions(settings)),
    wrapCompartment.of(settings.editor.wordWrap ? EditorView.lineWrapping : []),
    vimCompartment.of([]),
    search({ top: true }),
    // Squiggles come from the project's typecheck via setDiagnostics below;
    // there is no language server (see README "Known limitations").
    lintGutter(),
    keymap.of([
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...lintKeymap,
      indentWithTab,
    ]),
    // Cmd/Ctrl+click jumps to the identifier's declaration, like an IDE.
    EditorView.domEventHandlers({
      mousedown(event, view) {
        if (!(event.metaKey || event.ctrlKey) || event.button !== 0) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) return false;
        view.dispatch({ selection: { anchor: pos } });
        event.preventDefault();
        void goToDefinition();
        return true;
      },
    }),
    language ?? [],
    editorTheme,
    EditorView.updateListener.of((update) => {
      const store = useAppStore.getState();
      if (update.docChanged && activeTabId) {
        store.updateTabContent(activeTabId, update.state.doc.toString());
      }
      if ((update.selectionSet || update.docChanged) && activeTabId) {
        const cursor = cursorAt(update.state);
        store.setCursor(activeTabId, cursor.line, cursor.column);
      }
    }),
  ];
}

function createState(
  tab: EditorTab,
  settings: Settings,
  workspaceSymbols: { readonly current: Map<string, WorkspaceSymbol[]> },
): EditorState {
  return EditorState.create({
    doc: tab.content,
    extensions: extensionsFor(tab, settings, workspaceSymbols),
  });
}

function cursorAt(state: EditorState): { line: number; column: number } {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  return { line: line.number, column: head - line.from + 1 };
}

function reportCursor(state: EditorState): void {
  const cursor = cursorAt(state);
  useAppStore.getState().setCursor(activeTabId, cursor.line, cursor.column);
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

/* ------------------------------- minimap -------------------------------- */

function drawMinimap(view: EditorView, canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const width = canvas.width;
  const height = canvas.height;
  if (width === 0 || height === 0) return;

  ctx.clearRect(0, 0, width, height);
  const doc = view.state.doc;
  const lineCount = Math.max(doc.lines, 1);
  const lineHeight = Math.max(height / lineCount, 1);

  const ink =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--text-muted")
      .trim() || "#8a94a8";
  const accent =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--accent")
      .trim() || "#6366f1";

  // Bars: indent → x, length → width (120-char scale). Very large files are
  // sampled so a scroll never paints tens of thousands of rectangles.
  const step = Math.max(1, Math.ceil(doc.lines / 2000));
  for (let line = 1; line <= doc.lines; line += step) {
    const text = doc.line(line).text;
    if (!text.trim()) continue;
    const indent = text.match(/^[ \t]*/)?.[0].length ?? 0;
    const x = Math.min(indent * 1.6, width - 10);
    const w = Math.min(Math.max((text.trim().length / 120) * (width - 8), 3), width - x - 2);
    const y = ((line - 1) / lineCount) * height;
    const cursorLine = doc.lineAt(view.state.selection.main.head).number === line;
    ctx.fillStyle = cursorLine ? accent : ink;
    ctx.globalAlpha = cursorLine ? 0.9 : 0.45;
    const h = Math.max(lineHeight * 0.7, 1);
    ctx.fillRect(x, y, w, h);
  }
  ctx.globalAlpha = 1;

  // Viewport rectangle.
  const scroller = view.scrollDOM;
  const totalHeight = scroller.scrollHeight || 1;
  const viewTop = (scroller.scrollTop / totalHeight) * height;
  const viewHeight = Math.max(
    (scroller.clientHeight / totalHeight) * height,
    8,
  );
  ctx.strokeStyle = accent;
  ctx.globalAlpha = 0.55;
  ctx.strokeRect(0.5, Math.min(viewTop, height - viewHeight), width - 1, viewHeight);
  ctx.globalAlpha = 1;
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
  const minimapRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const latestTab = useRef(tab);
  latestTab.current = tab;
  const minimapEnabled = settings.editor.minimap;
  const project = useAppStore((state) => state.project);
  const projectFiles = useAiStore((state) => state.projectFiles);
  const loadProjectFiles = useAiStore((state) => state.loadProjectFiles);
  const loadedProject = useRef<string | null>(null);
  const workspaceSymbols = useMemo(
    () => indexWorkspaceSymbols(projectFiles),
    [projectFiles],
  );
  const workspaceSymbolsRef = useRef(workspaceSymbols);
  workspaceSymbolsRef.current = workspaceSymbols;

  useEffect(() => {
    if (!project) {
      loadedProject.current = null;
      return;
    }
    if (loadedProject.current === project.path) return;
    loadedProject.current = project.path;
    void loadProjectFiles();
  }, [project, loadProjectFiles]);

  const paintMinimap = () => {
    const view = viewRef.current;
    const canvas = minimapRef.current;
    if (!view || !canvas) return;
    // Size the backing store to the CSS box at device resolution, or the strip
    // renders blurry on Retina displays.
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round((canvas.clientWidth || 64) * dpr);
    const height = Math.round((canvas.clientHeight || 400) * dpr);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    drawMinimap(view, canvas);
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const initial = latestTab.current;
    let state = editorStateCache.get(initial.id);
    if (!state) {
      state = createState(initial, settingsRef.current, workspaceSymbolsRef);
      editorStateCache.set(initial.id, state);
    }

    activeTabId = initial.id;

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    setActiveEditorView(view);
    restoreScroll(view, initial.id);
    reportCursor(view.state);
    view.scrollDOM.addEventListener("scroll", paintMinimap);
    requestAnimationFrame(paintMinimap);

    return () => {
      view.scrollDOM.removeEventListener("scroll", paintMinimap);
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
      const created = createState(latestTab.current, settingsRef.current, workspaceSymbolsRef);
      editorStateCache.set(tab.id, created);
      view.setState(created);
    }

    applyLayout(view, settingsRef.current);
    restoreScroll(view, tab.id);
    reportCursor(view.state);
    requestAnimationFrame(paintMinimap);
    // Opening a file from the explorer must not steal focus from the tree, or
    // its keyboard navigation would hand the next arrow key to the editor.
    if (!document.activeElement?.closest(".tree")) view.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);

  useEffect(() => {
    const view = viewRef.current;
    if (view) applyLayout(view, settings);
  }, [settings.editor.tabSize, settings.editor.wordWrap, settings.editor.vimMode]);

  useEffect(() => {
    paintMinimap();
  }, [tab.id, tab.content, minimapEnabled]);

  // A window resize changes the minimap's CSS box, so its backing store resizes.
  useEffect(() => {
    if (!minimapEnabled) return;
    const canvas = minimapRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => paintMinimap());
    observer.observe(canvas);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minimapEnabled]);

  // "Go to definition" / outline jumps land here: place the cursor and scroll.
  const revealRequest = useAppStore((state) => state.revealRequest);
  const clearRevealRequest = useAppStore((state) => state.clearRevealRequest);
  useEffect(() => {
    if (!revealRequest || revealRequest.path !== tab.path) return;
    const view = viewRef.current;
    clearRevealRequest();
    if (view) revealLine(view, revealRequest.line, revealRequest.column);
  }, [revealRequest, tab.path, clearRevealRequest]);

  // A reload from disk replaces the buffer: rebuild state so undo starts clean.
  const reloadTokenRef = useRef(tab.reloadToken);
  useEffect(() => {
    if (tab.reloadToken === reloadTokenRef.current) return;
    reloadTokenRef.current = tab.reloadToken;

    const view = viewRef.current;
    if (!view) return;

    const created = createState(latestTab.current, settingsRef.current, workspaceSymbolsRef);
    editorStateCache.set(tab.id, created);
    view.setState(created);
    reportCursor(view.state);
    requestAnimationFrame(paintMinimap);
  }, [tab.reloadToken, tab.id]);

  // Refresh lint squiggles after a save by running the project's configured
  // typecheck. Debounced because the backend runs a real compiler command.
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !backend.isDesktop) return;
    const timer = setTimeout(() => {
      void backend
        .diagnoseProject()
        .then((problems) => {
          if (viewRef.current !== view) return;
          const visible = problems.filter(
            (problem) =>
              !problem.path ||
              problem.path === tab.path ||
              problem.path.endsWith(tab.path),
          );
          view.dispatch(
            setDiagnostics(
              view.state,
              buildLintDiagnostics(view.state.doc.toString(), tab.path, visible),
            ),
          );
        })
        .catch(() => {
          // Diagnostics are best-effort; a failed run must not break editing.
        });
    }, 800);
    return () => clearTimeout(timer);
    // savedContent changes on save; reloadToken on disk reload. Tab switches
    // already rebuild the cached state (with its own diagnostics).
  }, [tab.id, tab.savedContent, tab.reloadToken]);

  const canvasClick = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    const view = viewRef.current;
    const canvas = minimapRef.current;
    if (!view || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.height === 0) return;
    const fraction = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    revealLine(view, Math.round(fraction * view.state.doc.lines));
  };

  const style = {
    "--editor-font-size": `${settings.editor.fontSize}px`,
  } as CSSProperties;

  return (
    <div className="editor-with-minimap" style={style}>
      <div className="code-host" ref={hostRef} style={style} />
      {minimapEnabled ? (
        <canvas
          ref={minimapRef}
          className="minimap"
          width={64}
          height={1000}
          onClick={canvasClick}
          title="Minimap — click to jump"
          aria-label="Minimap"
        />
      ) : null}
    </div>
  );
}
