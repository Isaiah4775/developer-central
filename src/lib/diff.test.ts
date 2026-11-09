import { describe, expect, it } from "vitest";
import { diffHunks, diffLines, diffStats, isSameText, splitLines } from "./diff";

const kinds = (before: string, after: string): string =>
  diffLines(before, after)
    .map((line) => (line.kind === "same" ? " " : line.kind === "add" ? "+" : "-"))
    .join("");

describe("diffLines", () => {
  it("marks identical text as unchanged", () => {
    const lines = diffLines("a\nb", "a\nb");
    expect(lines.every((line) => line.kind === "same")).toBe(true);
    expect(diffStats(lines)).toEqual({ added: 0, removed: 0 });
  });

  it("reports a single insertion", () => {
    expect(kinds("a\nc", "a\nb\nc")).toBe(" + ");
  });

  it("reports a single removal", () => {
    expect(kinds("a\nb\nc", "a\nc")).toBe(" - ");
  });

  it("reports a replacement as remove then add", () => {
    expect(kinds("a\nb", "a\nz")).toBe(" -+");
  });

  it("handles empty sides", () => {
    expect(diffStats(diffLines("", "one\ntwo"))).toEqual({ added: 2, removed: 0 });
    expect(diffStats(diffLines("one\ntwo", ""))).toEqual({ added: 0, removed: 2 });
    expect(diffLines("", "")).toEqual([]);
  });

  it("numbers both sides independently", () => {
    const lines = diffLines("a\nb\nc", "a\nc\nd");
    const added = lines.find((line) => line.kind === "add");
    expect(added).toMatchObject({ text: "d", oldLine: null, newLine: 3 });
    const removed = lines.find((line) => line.kind === "remove");
    expect(removed).toMatchObject({ text: "b", oldLine: 2, newLine: null });
  });

  it("does not care about CRLF line endings", () => {
    expect(isSameText("a\r\nb", "a\nb")).toBe(true);
    expect(diffHunks(diffLines("a\r\nb", "a\nb"))).toEqual([]);
  });

  it("falls back to a block swap instead of allocating a huge table", () => {
    const before = Array.from({ length: 3000 }, (_, index) => `old-${index}`).join("\n");
    const after = Array.from({ length: 3000 }, (_, index) => `new-${index}`).join("\n");
    const lines = diffLines(before, after);
    expect(lines).toHaveLength(6000);
    expect(diffStats(lines)).toEqual({ added: 3000, removed: 3000 });
  });
});

describe("diffHunks", () => {
  it("keeps three lines of context and merges nearby changes", () => {
    const before = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"].join("\n");
    const after = ["1", "2", "3", "4", "X", "6", "7", "8", "Y", "10", "11", "12"].join("\n");
    const hunks = diffHunks(diffLines(before, after));
    expect(hunks).toHaveLength(1);
    expect(hunks[0].lines.some((line) => line.text === "X")).toBe(true);
    expect(hunks[0].lines.some((line) => line.text === "Y")).toBe(true);
  });

  it("returns nothing when nothing changed", () => {
    expect(diffHunks(diffLines("same", "same"))).toEqual([]);
  });

  it("splits distant changes into separate hunks", () => {
    const before = Array.from({ length: 40 }, (_, index) => `line-${index}`);
    const after = [...before];
    after[0] = "first";
    after[39] = "last";
    expect(diffHunks(diffLines(before.join("\n"), after.join("\n")))).toHaveLength(2);
  });
});

describe("splitLines", () => {
  it("treats an empty document as no lines", () => {
    expect(splitLines("")).toEqual([]);
    expect(splitLines("a\n")).toEqual(["a", ""]);
  });
});
