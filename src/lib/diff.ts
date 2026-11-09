/**
 * Line diff used by the AI edit review surface.
 *
 * A longest-common-subsequence table gives an exact, readable diff; the table is
 * capped so a pathological pair of files degrades to "everything replaced"
 * instead of allocating gigabytes.
 */

export type DiffKind = "same" | "add" | "remove";

export interface DiffLine {
  kind: DiffKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
}

export interface DiffHunk {
  oldStart: number;
  newStart: number;
  lines: DiffLine[];
}

/** Above this many cells the LCS table is skipped in favour of a block swap. */
const MAX_CELLS = 4_000_000;

export function splitLines(text: string): string[] {
  const normalised = text.replace(/\r\n/g, "\n");
  if (normalised === "") return [];
  return normalised.split("\n");
}

function replaced(before: string[], after: string[]): DiffLine[] {
  const lines: DiffLine[] = [];
  before.forEach((text, index) =>
    lines.push({ kind: "remove", text, oldLine: index + 1, newLine: null }),
  );
  after.forEach((text, index) =>
    lines.push({ kind: "add", text, oldLine: null, newLine: index + 1 }),
  );
  return lines;
}

export function diffLines(beforeText: string, afterText: string): DiffLine[] {
  const before = splitLines(beforeText);
  const after = splitLines(afterText);
  const rows = before.length;
  const columns = after.length;

  if (rows === 0 && columns === 0) return [];
  if (rows * columns > MAX_CELLS) return replaced(before, after);

  // table[i][j] = length of the LCS of before[i..] and after[j..]
  const width = columns + 1;
  const table = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        before[i] === after[j]
          ? table[(i + 1) * width + (j + 1)] + 1
          : Math.max(table[(i + 1) * width + j], table[i * width + (j + 1)]);
    }
  }

  const lines: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < columns) {
    if (before[i] === after[j]) {
      lines.push({ kind: "same", text: before[i], oldLine: i + 1, newLine: j + 1 });
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j] >= table[i * width + (j + 1)]) {
      lines.push({ kind: "remove", text: before[i], oldLine: i + 1, newLine: null });
      i += 1;
    } else {
      lines.push({ kind: "add", text: after[j], oldLine: null, newLine: j + 1 });
      j += 1;
    }
  }
  while (i < rows) {
    lines.push({ kind: "remove", text: before[i], oldLine: i + 1, newLine: null });
    i += 1;
  }
  while (j < columns) {
    lines.push({ kind: "add", text: after[j], oldLine: null, newLine: j + 1 });
    j += 1;
  }
  return lines;
}

/** Group changed lines into hunks with a few lines of context around each. */
export function diffHunks(lines: DiffLine[], context = 3): DiffHunk[] {
  const changed: number[] = [];
  lines.forEach((line, index) => {
    if (line.kind !== "same") changed.push(index);
  });
  if (changed.length === 0) return [];

  const ranges: [number, number][] = [];
  for (const index of changed) {
    const start = Math.max(0, index - context);
    const end = Math.min(lines.length - 1, index + context);
    const last = ranges[ranges.length - 1];
    if (last && start <= last[1] + 1) {
      last[1] = Math.max(last[1], end);
    } else {
      ranges.push([start, end]);
    }
  }

  return ranges.map(([start, end]) => {
    const slice = lines.slice(start, end + 1);
    return {
      oldStart: slice.find((line) => line.oldLine !== null)?.oldLine ?? 0,
      newStart: slice.find((line) => line.newLine !== null)?.newLine ?? 0,
      lines: slice,
    };
  });
}

export function diffStats(lines: DiffLine[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (line.kind === "add") added += 1;
    else if (line.kind === "remove") removed += 1;
  }
  return { added, removed };
}

/** True when both texts hold the same lines, ignoring line-ending style. */
export function isSameText(a: string, b: string): boolean {
  return a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");
}
