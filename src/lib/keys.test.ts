import { describe, expect, it } from "vitest";
import { formatShortcut, isFunctionKeySpec, isMac, matchesEvent, modLabel } from "@/lib/keys";

interface KeyInit {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

/** Node has no keyboard, so build exactly the fields the matcher reads. */
function keyEvent(init: KeyInit): KeyboardEvent {
  return {
    key: init.key,
    code: init.code ?? "",
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    shiftKey: init.shiftKey ?? false,
    altKey: init.altKey ?? false,
  } as KeyboardEvent;
}

/** The matcher is platform-aware, and the test host may itself be a Mac. */
const MOD = isMac ? { metaKey: true } : { ctrlKey: true };
const WRONG_MOD = isMac ? { ctrlKey: true } : { metaKey: true };

describe("matchesEvent", () => {
  it("requires the primary modifier and the key", () => {
    expect(matchesEvent(keyEvent({ key: "k", ...MOD }), "Mod+K")).toBe(true);
    expect(matchesEvent(keyEvent({ key: "k" }), "Mod+K")).toBe(false);
    expect(matchesEvent(keyEvent({ key: "p", ...MOD }), "Mod+K")).toBe(false);
  });

  it("matches a letter accelerator when Option rewrote the key", () => {
    expect(
      matchesEvent(
        keyEvent({ key: "å", code: "KeyA", ...MOD, altKey: true }),
        "Mod+Alt+A",
      ),
    ).toBe(true);
    expect(
      matchesEvent(
        keyEvent({ key: "å", code: "KeyA", ...MOD, altKey: true }),
        "Mod+Alt+R",
      ),
    ).toBe(false);
  });

  it("rejects the other platform's modifier", () => {
    expect(matchesEvent(keyEvent({ key: "k", ...WRONG_MOD }), "Mod+K")).toBe(false);
  });

  it("respects shift and alt", () => {
    expect(
      matchesEvent(keyEvent({ key: "S", ...MOD, shiftKey: true }), "Mod+Shift+S"),
    ).toBe(true);
    expect(matchesEvent(keyEvent({ key: "S", ...MOD }), "Mod+Shift+S")).toBe(false);
    expect(
      matchesEvent(
        keyEvent({ key: "ArrowRight", ...MOD, altKey: true }),
        "Mod+Alt+ArrowRight",
      ),
    ).toBe(true);
  });

  it("matches named keys and punctuation", () => {
    expect(matchesEvent(keyEvent({ key: "Enter" }), "Enter")).toBe(true);
    expect(matchesEvent(keyEvent({ key: "`", ...MOD }), "Mod+`")).toBe(true);
  });
});

describe("isFunctionKeySpec", () => {
  it("recognises function keys only", () => {
    expect(isFunctionKeySpec("F2")).toBe(true);
    expect(isFunctionKeySpec("F12")).toBe(true);
    expect(isFunctionKeySpec("Mod+F2")).toBe(false);
    expect(isFunctionKeySpec("Enter")).toBe(false);
    expect(isFunctionKeySpec("f2")).toBe(false);
  });
});

describe("formatShortcut", () => {
  it("renders the platform modifier and the key", () => {
    expect(formatShortcut("Mod+K")).toBe(isMac ? `${modLabel}K` : `${modLabel}+K`);
    expect(formatShortcut("Mod+Shift+P")).toBe(
      isMac ? `${modLabel}⇧P` : `${modLabel}+Shift+P`,
    );
  });

  it("returns an empty string without a spec", () => {
    expect(formatShortcut()).toBe("");
  });
});
