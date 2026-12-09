import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import type { Extension } from "@codemirror/state";

/** Editor chrome. Colours come from CSS variables so the theme flips live. */
const chrome = EditorView.theme(
  {
    "&": {
      height: "100%",
      color: "var(--text-primary)",
      backgroundColor: "var(--editor-bg)",
    },
    ".cm-scroller": {
      fontFamily: "var(--font-mono)",
      fontSize: "var(--editor-font-size, 13px)",
      lineHeight: "1.7",
      overflow: "auto",
    },
    ".cm-content": {
      padding: "12px 0 40vh",
      caretColor: "var(--accent)",
    },
    "&.cm-focused": { outline: "none" },
    "&.cm-focused .cm-cursor": {
      borderLeftColor: "var(--accent)",
      borderLeftWidth: "2px",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      {
        backgroundColor: "var(--selection-bg)",
      },
    ".cm-gutters": {
      backgroundColor: "var(--editor-bg)",
      color: "var(--gutter-fg)",
      border: "none",
      paddingLeft: "8px",
      userSelect: "none",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      padding: "0 10px 0 6px",
      minWidth: "34px",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "transparent",
      color: "var(--text-primary)",
    },
    ".cm-activeLine": { backgroundColor: "var(--active-line)" },
    ".cm-foldGutter .cm-gutterElement": { color: "var(--gutter-fg)" },
    ".cm-selectionMatch": { backgroundColor: "var(--selection-match)" },
    ".cm-symbol-highlight": {
      backgroundColor: "var(--selection-match)",
      borderRadius: "2px",
      boxShadow: "0 0 0 1px var(--selection-match)",
    },
    ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
      backgroundColor: "var(--bracket-match)",
      outline: "none",
    },
    ".cm-searchMatch": {
      backgroundColor: "var(--search-match)",
      outline: "1px solid var(--search-match-border)",
      borderRadius: "2px",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "var(--accent-soft)",
    },
    ".cm-panels": {
      backgroundColor: "var(--bg-panel)",
      color: "var(--text-primary)",
      borderBottom: "1px solid var(--border)",
    },
    ".cm-panels.cm-panels-bottom": {
      borderTop: "1px solid var(--border)",
      borderBottom: "none",
    },
    ".cm-panel.cm-search": {
      padding: "8px 10px",
      fontFamily: "var(--font-sans)",
      fontSize: "12px",
    },
    ".cm-panel.cm-search input, .cm-panel.cm-search button, .cm-textfield":
      {
        backgroundColor: "var(--bg-elevated)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-strong)",
        borderRadius: "6px",
        padding: "3px 8px",
        fontFamily: "var(--font-sans)",
        fontSize: "12px",
        marginRight: "6px",
      },
    ".cm-panel.cm-search label": {
      color: "var(--text-secondary)",
      fontSize: "11px",
      marginRight: "8px",
    },
    ".cm-panel.cm-search button:hover": {
      backgroundColor: "var(--bg-hover)",
    },
    ".cm-tooltip": {
      backgroundColor: "var(--bg-elevated)",
      border: "1px solid var(--border-strong)",
      borderRadius: "8px",
      boxShadow: "var(--shadow-lg)",
    },
    ".cm-placeholder": { color: "var(--text-muted)" },
    ".cm-selectionBackground": { backgroundColor: "var(--selection-bg)" },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([
  { tag: tags.keyword, color: "var(--syntax-keyword)" },
  { tag: [tags.name, tags.deleted, tags.character, tags.propertyName], color: "var(--syntax-property)" },
  { tag: [tags.function(tags.variableName), tags.labelName], color: "var(--syntax-function)" },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: "var(--syntax-constant)" },
  { tag: [tags.definition(tags.name), tags.separator], color: "var(--syntax-variable)" },
  { tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: "var(--syntax-type)" },
  { tag: [tags.operator, tags.operatorKeyword, tags.url, tags.escape, tags.regexp, tags.special(tags.string)], color: "var(--syntax-operator)" },
  { tag: [tags.meta, tags.comment], color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "600" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--syntax-link)", textDecoration: "underline" },
  { tag: tags.heading, fontWeight: "600", color: "var(--syntax-heading)" },
  { tag: [tags.atom, tags.bool, tags.null], color: "var(--syntax-constant)" },
  { tag: tags.string, color: "var(--syntax-string)" },
  { tag: tags.tagName, color: "var(--syntax-keyword)" },
  { tag: tags.attributeName, color: "var(--syntax-property)" },
  { tag: tags.invalid, color: "var(--danger)" },
]);

export const editorTheme: Extension = [chrome, syntaxHighlighting(highlight)];
