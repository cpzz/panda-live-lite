/**
 * File-to-language mapping generated from Shiki's bundled language metadata.
 * The same snapshot is embedded by the Go backend so both layers accept the
 * same set of editable file extensions.
 */
import data from "./shiki-languages.json";

const EXTENSION_LANGUAGES = data.extensions as Record<string, string>;
const LANGUAGE_NAMES = data.names as Record<string, string>;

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

/** Default extension appended when the typed name has no extension. */
export const DEFAULT_NEW_DOCUMENT_EXTENSION = "md";

/** Strip a leading dot and normalize case from a user-supplied extension. */
export function normalizeExtension(value: string): string {
  return value.trim().replace(/^\.+/, "").toLowerCase();
}

/** Split a typed file name into its stem and lowercase extension. A leading
 * dot denotes a hidden file, not an extension. */
export function splitDocumentName(name: string): { stem: string; extension: string } {
  const trimmed = name.trim();
  const dot = trimmed.lastIndexOf(".");
  return dot < 1
    ? { stem: trimmed, extension: "" }
    : { stem: trimmed.slice(0, dot), extension: trimmed.slice(dot + 1).toLowerCase() };
}

/** Resolve the human-readable name of a Shiki language id. */
export function shikiLanguageName(id: string): string {
  return LANGUAGE_NAMES[id] ?? id;
}

/** Type information derived from the name typed in the new-document dialog. */
export interface NewDocumentTypeInfo {
  /** Shiki language of the final file name, or null when unrecognized. */
  language: string | null;
  /** True when no extension was typed and .md will be appended. */
  isDefault: boolean;
  /** True when the typed extension is not recognized. */
  isOther: boolean;
}

/** Derive the displayed type from a typed document name. */
export function newDocumentTypeInfo(name: string): NewDocumentTypeInfo {
  const trimmed = name.trim();
  const { extension } = splitDocumentName(trimmed);
  if (!extension) {
    return { language: "markdown", isDefault: true, isOther: false };
  }
  const language = shikiLanguageForPath(trimmed);
  return { language, isDefault: false, isOther: language === null };
}

/** Final file name to create; a bare name becomes a Markdown document. */
export function newDocumentFileName(name: string): string {
  const trimmed = name.trim();
  const { extension } = splitDocumentName(trimmed);
  return extension ? trimmed : `${trimmed}.${DEFAULT_NEW_DOCUMENT_EXTENSION}`;
}

/** Language used by the editor; unknown or missing extensions are plain text. */
export function editorLanguageForPath(path: string): string {
  return shikiLanguageForPath(path) ?? "text";
}
