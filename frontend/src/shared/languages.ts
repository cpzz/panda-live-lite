/**
 * File-to-language mapping generated from Shiki's bundled language metadata.
 * The same snapshot is embedded by the Go backend so both layers accept the
 * same set of editable file extensions.
 */
import data from "./shiki-languages.json";

const EXTENSION_LANGUAGES = data.extensions as Record<string, string>;

/** Resolve a bare Shiki language id or alias (also used by code fences). */
export function resolveShikiLanguage(value: string): string | null {
  const key = value.toLowerCase();
  return EXTENSION_LANGUAGES[key] ?? (key === "plaintext" ? "text" : null);
}

/** Resolve the Shiki language for a file path from its extension. */
export function shikiLanguageForPath(path: string): string | null {
  const name = path.split(/[\\/]/).pop() ?? "";
  const dot = name.lastIndexOf(".");
  if (dot < 0) return null;
  return resolveShikiLanguage(name.slice(dot + 1));
}

/** Markdown keeps the full preview/split pipeline; other formats edit only. */
export function isMarkdownPath(path: string): boolean {
  return shikiLanguageForPath(path) === "markdown";
}

/** Whether the backend accepts this path as an editable text document. */
export function isEditablePath(path: string): boolean {
  return shikiLanguageForPath(path) !== null;
}
