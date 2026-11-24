/**
 * Keyboard plumbing shared by the palette, the shortcut hook and the UI chips.
 * A spec looks like "Mod+Shift+K", "Mod+,", "Mod+`" or "F5".
 */

export const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

export const modLabel = isMac ? "⌘" : "Ctrl";

const KEY_GLYPHS: Record<string, string> = {
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
  Enter: "↩",
  Escape: "esc",
  Backspace: "⌫",
  Tab: "⇥",
  " ": "space",
  "`": "`",
  ",": ",",
};

interface ParsedSpec {
  mod: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

export function parseSpec(spec: string): ParsedSpec {
  const parts = spec.split("+");
  const key = parts[parts.length - 1] ?? "";
  return {
    mod: parts.includes("Mod"),
    shift: parts.includes("Shift"),
    alt: parts.includes("Alt"),
    key,
  };
}

/** Human-readable chip text, e.g. "⌘⇧P" or "Ctrl+Shift+P". */
export function formatShortcut(spec?: string): string {
  if (!spec) return "";
  const { mod, shift, alt, key } = parseSpec(spec);
  const tokens: string[] = [];
  if (mod) tokens.push(modLabel);
  if (shift) tokens.push(isMac ? "⇧" : "Shift");
  if (alt) tokens.push(isMac ? "⌥" : "Alt");
  const glyph = KEY_GLYPHS[key] ?? key.toUpperCase();
  tokens.push(glyph);
  return isMac ? tokens.join("") : tokens.join("+");
}

export function matchesEvent(event: KeyboardEvent, spec: string): boolean {
  const { mod, shift, alt, key } = parseSpec(spec);
  const modifierPressed = isMac ? event.metaKey : event.ctrlKey;
  const wrongModifier = isMac ? event.ctrlKey : event.metaKey;

  if (mod !== modifierPressed) return false;
  if (mod && wrongModifier) return false;
  if (shift !== event.shiftKey) return false;
  if (alt !== event.altKey) return false;

  const pressed = event.key;
  if (key.length === 1) {
    if (pressed.toLowerCase() === key.toLowerCase()) return true;
    // macOS rewrites event.key while Option is held ("å" for ⌥A), so fall back to
    // the physical key for letter and digit specs.
    const code = /^[a-z]$/i.test(key)
      ? `Key${key.toUpperCase()}`
      : /^[0-9]$/.test(key)
        ? `Digit${key}`
        : null;
    return code !== null && event.code === code;
  }
  return pressed === key;
}

/**
 * Function keys (F1–F12) are commands everywhere, including inside the editor,
 * where the contenteditable counts as a typing target.
 */
export function isFunctionKeySpec(spec: string): boolean {
  return /^F\d{1,2}$/.test(spec);
}

/** True when the user is typing into a field where plain-letter shortcuts must not fire. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    target.isContentEditable
  );
}
