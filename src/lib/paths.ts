/**
 * Resolve a relative path against a base directory, clamping at the project root.
 * Used by the terminal `cd` built-in before the backend re-validates the path.
 */
export function normalizeProjectPath(base: string, target: string): string {
  const segments = `${base ? `${base}/` : ""}${target}`.split("/");
  const stack: string[] = [];

  for (const segment of segments) {
    if (!segment || segment === ".") continue;
    if (segment === "..") stack.pop();
    else stack.push(segment);
  }

  return stack.join("/");
}
