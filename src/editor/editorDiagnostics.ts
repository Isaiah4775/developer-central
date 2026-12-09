import type { Diagnostic } from "@codemirror/lint";
import type { Problem } from "@/types";

/**
 * Map backend Problems (from the project's configured typecheck/lint command,
 * see `services::diagnostics`) to CodeMirror lint diagnostics for one tab.
 *
 * Pure function, no DOM — unit-tested in the node environment. `doc` is the
 * current buffer text; `tabPath` is the project-relative path the editor shows.
 */
export function buildLintDiagnostics(
  doc: string,
  tabPath: string,
  problems: Problem[],
): Diagnostic[] {
  const lines = doc.split("\n");
  const diagnostics: Diagnostic[] = [];

  for (const problem of problems) {
    // Compiler paths are project-relative but may be absolute on Windows;
    // match exactly, or by suffix when one contains the other.
    const path = problem.path ?? "";
    if (path && path !== tabPath && !path.endsWith(tabPath) && !tabPath.endsWith(path)) {
      continue;
    }
    const lineNumber = Math.min(Math.max(problem.line ?? 1, 1), lines.length);
    const line = lines[lineNumber - 1] ?? "";
    const column = Math.min(Math.max(problem.column ?? 1, 1), Math.max(line.length, 1));
    const from = lines
      .slice(0, lineNumber - 1)
      .reduce((sum, part) => sum + part.length + 1, 0) + (column - 1);
    // Highlight to end of the line (at least one char so the marker is visible).
    const to = Math.min(from + Math.max(line.length - (column - 1), 1), doc.length);
    diagnostics.push({
      from,
      to,
      severity:
        problem.severity === "error"
          ? "error"
          : problem.severity === "warning"
            ? "warning"
            : "info",
      message: problem.code ? `${problem.code}: ${problem.message}` : problem.message,
      source: problem.source,
    });
  }
  return diagnostics;
}
