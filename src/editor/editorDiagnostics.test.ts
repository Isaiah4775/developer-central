import { describe, expect, it } from "vitest";
import { buildLintDiagnostics } from "./editorDiagnostics";
import type { Problem } from "@/types";

const problem = (patch: Partial<Problem>): Problem => ({
  severity: "error",
  path: "src/main.ts",
  line: 2,
  column: 5,
  message: "bad type",
  source: "TypeScript",
  ...patch,
});

const DOC = "const a = 1;\nconst b: number = \"x\";\nconsole.log(b);";

describe("buildLintDiagnostics", () => {
  it("maps a problem to a positioned diagnostic", () => {
    const [diagnostic] = buildLintDiagnostics(DOC, "src/main.ts", [problem({})]);
    const docLines = DOC.split("\n");
    const line2Start = docLines[0].length + 1;
    expect(diagnostic.from).toBe(line2Start + 4); // line 2, column 5
    expect(diagnostic.to).toBe(line2Start + docLines[1].length); // end of line 2
    expect(diagnostic.severity).toBe("error");
    expect(diagnostic.message).toBe("bad type");
  });

  it("ignores problems for other files", () => {
    const diagnostics = buildLintDiagnostics(DOC, "src/main.ts", [
      problem({ path: "src/other.ts" }),
    ]);
    expect(diagnostics).toEqual([]);
  });

  it("clamps out-of-range lines and columns", () => {
    const [diagnostic] = buildLintDiagnostics(DOC, "src/main.ts", [
      problem({ line: 999, column: 999 }),
    ]);
    expect(diagnostic.from).toBeLessThanOrEqual(DOC.length);
    expect(diagnostic.to).toBeLessThanOrEqual(DOC.length);
    expect(diagnostic.to).toBeGreaterThanOrEqual(diagnostic.from);
  });

  it("maps severities", () => {
    const [warning, info] = buildLintDiagnostics(DOC, "src/main.ts", [
      problem({ severity: "warning", line: 1 }),
      problem({ severity: "info", line: 3 }),
    ]);
    expect(warning.severity).toBe("warning");
    expect(info.severity).toBe("info");
  });

  it("includes the diagnostic code in the hover message", () => {
    const [diagnostic] = buildLintDiagnostics(DOC, "src/main.ts", [
      problem({ code: "TS2322", message: "Type is not assignable" }),
    ]);
    expect(diagnostic.message).toBe("TS2322: Type is not assignable");
  });

  it("matches absolute compiler paths by suffix", () => {
    const diagnostics = buildLintDiagnostics(DOC, "src/main.ts", [
      problem({ path: "/Users/dev/proj/src/main.ts" }),
    ]);
    expect(diagnostics).toHaveLength(1);
  });
});
