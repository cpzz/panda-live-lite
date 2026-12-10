/**
 * Virtual identity for in-memory untitled documents. The path keeps a .md
 * suffix so the existing Markdown editor and preview detection work unchanged;
 * no backend call may be made with one of these paths.
 */
export const UNTITLED_PREFIX = "untitled:/";
export const DEFAULT_UNTITLED_NAME = "untitled.md";

export function isUntitledPath(path: string): boolean {
  return path.startsWith(UNTITLED_PREFIX);
}

export function untitledName(path: string): string {
  return isUntitledPath(path) ? path.slice(UNTITLED_PREFIX.length) : "";
}

export function makeUntitledPath(name: string): string {
  return `${UNTITLED_PREFIX}${name}`;
}

/** Build untitled.md, untitled-2.md, ... while avoiding names already open. */
export function nextUntitledName(usedNames: string[]): string {
  const taken = new Set(usedNames.map((name) => name.toLowerCase()));
  if (!taken.has(DEFAULT_UNTITLED_NAME)) return DEFAULT_UNTITLED_NAME;
  const dot = DEFAULT_UNTITLED_NAME.lastIndexOf(".");
  const stem = dot > 0 ? DEFAULT_UNTITLED_NAME.slice(0, dot) : DEFAULT_UNTITLED_NAME;
  const extension = dot > 0 ? DEFAULT_UNTITLED_NAME.slice(dot) : "";
  for (let ordinal = 2; ordinal <= 10000; ordinal += 1) {
    const candidate = `${stem}-${ordinal}${extension}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${stem}-${Date.now()}${extension}`;
}

/** Add an ordinal to a file name, keeping its extension (untitled-2.md). */
export function withNameOrdinal(name: string, ordinal: number): string {
  if (ordinal <= 1) return name;
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  return `${stem}-${ordinal}${extension}`;
}
