/**
 * Editor session persistence: which project was open, which files were open and
 * which tab was active. Stored locally and replayed only for the same project,
 * with every path re-read through the Rust sandbox on restore.
 */
export interface SessionSnapshot {
  projectPath: string;
  openPaths: string[];
  activePath: string | null;
}

const STORAGE_KEY = "dcc.session";
const MAX_TABS = 12;

function isSafeRelativePath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.startsWith("/") &&
    !value.includes("..")
  );
}

export function loadSession(): SessionSnapshot | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;

    const candidate = parsed as Partial<SessionSnapshot>;
    if (typeof candidate.projectPath !== "string" || !candidate.projectPath) return null;

    const openPaths = Array.isArray(candidate.openPaths)
      ? candidate.openPaths.filter(isSafeRelativePath).slice(0, MAX_TABS)
      : [];
    const activePath =
      typeof candidate.activePath === "string" && candidate.activePath.length > 0
        ? candidate.activePath
        : null;

    return { projectPath: candidate.projectPath, openPaths, activePath };
  } catch {
    return null;
  }
}

export function saveSession(snapshot: SessionSnapshot): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...snapshot, openPaths: snapshot.openPaths.slice(0, MAX_TABS) }),
    );
  } catch {
    // Session restore is a convenience: a full quota must never break the app.
  }
}

export function clearSession(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore: nothing to recover here.
  }
}
